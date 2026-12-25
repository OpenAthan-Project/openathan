/* Browser tests use the production Digest implementation and simulated device
 * settings. Production settings/API and activation have separate C++ tests. */
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {mkdtemp,readFile}=require('node:fs/promises');
const {once}=require('node:events');
const {join}=require('node:path');
const firmwareDigest=require('./device_digest.cjs');
const {chromium,webkit}=require(require.resolve('playwright',{paths:[join(__dirname,'../web/device-ui')]}));
const rules={standard_offset:0,daylight_offset:0,start:{type:0,time_seconds:0,day:0,month:0,week:0,day_of_week:0},end:{type:0,time_seconds:0,day:0,month:0,week:0,day_of_week:0}};
function initial(){
 const times=['05:30','06:45','12:30','15:45','18:20','19:40'].map((time,i)=>({name:['Fajr','Sunrise','Dhuhr','Asr','Maghrib','Isha'][i],local:'2026-09-25 '+time,utc:Date.parse('2026-09-25T'+time+':00Z')/1000}));
 return {time_format:{schema:1,revision:1,hours:24,application:'applied'},schema:1,revision:1,setup:'active',application:'applied',automatic_ready:true,clock_ready:true,local_date:'2026-09-25',scheduler_fault:'none',playing:false,wifi_connected:true,hostname:'openathan-test.local',settings:{latitude:0,longitude:0,timezone:'UTC',timezone_rules:rules,method:'muslim_world_league',asr_method:'standard',high_latitude:'auto',volume:70,offsets:{fajr:0,sunrise:0,dhuhr:0,asr:0,maghrib:0,isha:0},enabled:{fajr:true,dhuhr:true,asr:true,maghrib:true,isha:true}},schedule:{state:'ready',times,conflicts:[]},next:{day:20721,prayer:2,name:'Asr',local:times[3].local,utc:times[3].utc}};
}
function stopQuran(device){
 device.playing=false;if("playback_busy" in device)device.playback_busy=false;if(device.dua)device.dua.phase="idle";if(device.quran||'playback_source' in device)device.playback_source='none';
 if(device.quran){device.quran.state='idle';if(device.quran.playback_token){const [boot,epoch]=device.quran.playback_token.split(':');device.quran.playback_token=boot+':'+(Number(epoch)+1);}}
}
async function fixture(){
  const state={device:initial(),lightMutations:0,lightDrop:false,lightFailRead:false,mutations:0,drop:false,failRead:false,posts:[],authenticated:0,
    now:100, challenges:[],cnonces:new Set()};
  const auth=firmwareDigest();
  const server=createServer(async(req,res)=>{
    const header=req.headers.authorization||'';
    let challenge;
    try{challenge=await auth.authorize(state.now,req.method,req.url,header);}
    catch(error){res.writeHead(500);res.end(error.message);return;}
    if(challenge){state.challenges.push(challenge);res.writeHead(401,{'WWW-Authenticate':challenge});res.end();return;}
    state.cnonces.add(/cnonce="([^"]*)"/.exec(header)?.[1]);
    state.authenticated++;
    if(!req.url.startsWith('/api/')){
      const files={'/':['index.html','text/html'],'/app.js':['app.js','text/javascript'],'/style.css':['style.css','text/css']};
      if(!files[req.url]){res.writeHead(404);res.end();return;}
      res.writeHead(200,{'Content-Type':files[req.url][1],'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"});res.end(await readFile(join(__dirname,'../web/device-ui',files[req.url][0])));return;
    }
    const send=(code,data)=>{res.writeHead(code,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(data));};
    if(req.method==='GET' && req.url==='/api/athan'){
      state.athanReads=(state.athanReads||0)+1;
      if(!state.athan){send(404,{error:'Not found'});return;}
      if(state.athanFailRead){send(503,{error:'Status unavailable'});return;}
      send(200,state.athan);return;
    }
    if(req.method==='GET' && req.url==='/api/firmware'){if(state.failRead){send(503,{error:'Status unavailable'});return;}send(200,state.device.firmware);return;}
    if(req.method==='GET' && req.url==='/api/dua'){send(200,state.device.dua);return;}
    if(req.method==='GET' && req.url==='/api/speaker-name'){if(state.nameFailRead){send(503,{error:'Read unavailable'});return;}send(200,state.device.speaker_name);return;}
    if(req.method==='GET' && req.url==='/api/time-format'){if(state.timeFailRead){send(503,{error:'Read unavailable'});return;}send(200,state.device.time_format);return;}
    if(req.method==='GET' && req.url==='/api/display'){if(state.screenFailRead){send(503,{error:'Read unavailable'});return;}send(200,state.device.display||{supported:false});return;}
    if(req.method==='GET' && req.url==='/api/lights'){if(state.lightFailRead){send(503,{error:'Read unavailable'});return;}send(200,state.device.lights||{supported:false});return;}
    if(req.method==='GET'){
      if(state.failRead && req.url==='/api/status'){send(503,{error:'Status unavailable'});return;}
      if(req.url==='/api/timezones'){
        state.timezoneReads=(state.timezoneReads||0)+1;
        if(state.failTimezones){send(503,{error:'Timezone list unavailable'});return;}
        send(200,{names:['UTC','America/Toronto']});return;
      }
      send(200,state.device);return;
    }
    let body='';for await(const data of req)body+=data;
    const payload=JSON.parse(body);state.posts.push({url:req.url,payload:structuredClone(payload),origin:req.headers.origin});
    if(req.headers.origin!==`http://${req.headers.host}`){send(403,{error:'Same-origin JSON required'});return;}
    if(req.url.startsWith('/api/athan/')){
      const athan=state.athan;
      if(req.url.endsWith('/selection')){
        if(payload.expected_revision!==athan.revision){send(409,{error:'Recording selection changed'});return;}
        athan.revision++;athan.state='waiting';athan.requested={normal:payload.normal,fajr:payload.fajr};athan.can_cancel=true;
      }else if(req.url.endsWith('/catalog'))athan.catalog.state='ready';
      else if(req.url.endsWith('/retry')){athan.state='waiting';athan.can_retry=false;athan.can_cancel=true;}
      else if(req.url.endsWith('/cancel')){athan.revision++;athan.state='idle';athan.requested=null;athan.can_cancel=false;}
      if(state.athanDrop){state.athanDrop=false;res.writeHead(202,{'Content-Type':'application/json'});res.end('{');return;}
      send(202,athan);return;
    }
    if(req.url.startsWith('/api/firmware/')){
      const firmware=state.device.firmware;
      if(req.url.endsWith('/automatic')){
        const preference=firmware.automatic_updates;
        if(payload.expected_revision!==preference.revision){send(409,{error:'Reload automatic updates before saving'});return;}
        if(payload.enabled!==preference.enabled){preference.enabled=payload.enabled;preference.revision++;state.automaticMutations=(state.automaticMutations||0)+1;}
        if(!payload.enabled&&firmware.queue_source==='automatic'){firmware.state='idle';firmware.queued_version='';delete firmware.queue_source;}
      }
      else if(req.url.endsWith('/check'))firmware.state='available';
      else if(req.url.endsWith('/install')){firmware.state='queued';firmware.queued_version=payload.version;firmware.queue_source='manual';}
      else if(req.url.endsWith('/cancel')){firmware.state='idle';firmware.queued_version='';}
      if(state.firmwareDrop){state.firmwareDrop=false;res.writeHead(200,{'Content-Type':'application/json'});res.end('{');return;}
      send(200,firmware);return;
    }
    if(req.url==='/api/dua'){
      if(payload.expected_revision!==state.device.dua.revision){send(409,{error:'Reload dua before saving'});return;}
      state.duaMutations=(state.duaMutations||0)+1;state.device.dua.enabled=payload.enabled;state.device.dua.revision++;
      if(state.duaDrop){state.duaDrop=false;res.writeHead(200,{'Content-Type':'application/json'});res.end('{');return;}
      send(200,state.device.dua);return;
    }
    if(req.url==='/api/dua/retry'){state.device.dua.state='waiting';send(200,state.device.dua);return;}
    if(req.url==='/api/speaker-name'){
      const name=state.device.speaker_name;
      if(payload.expected_revision!==name.revision){send(409,{error:'Reload name before saving'});return;}
      if(state.nameSaveFail){name.application='save_failed';send(503,{error:'Name could not be saved'});return;}
      if(payload.name!==name.name){name.name=payload.name;name.revision++;}
      if(state.nameDrop){state.nameDrop=false;res.writeHead(200,{'Content-Type':'application/json'});res.end('{');return;}
      send(200,name);return;
    }
    if(req.url==='/api/time-format'){
      if(payload.expected_revision!==state.device.time_format.revision){send(409,{error:'Reload time format before saving'});return;}
      state.timeMutations=(state.timeMutations||0)+1;state.device.time_format.hours=payload.hours;state.device.time_format.revision++;
      if(state.timeDrop){state.timeDrop=false;res.writeHead(200,{'Content-Type':'application/json'});res.end('{');return;}
      send(200,state.device.time_format);return;
    }
    if(req.url==='/api/display'){
      if(payload.expected_revision!==state.device.display.revision){send(409,{error:'Reload screen brightness before saving'});return;}
      if(state.screenSaveFail){state.device.display.application='save_failed';send(503,{error:'Screen brightness could not be saved; restart the device'});return;}
      if(payload.brightness_percent!==state.device.display.brightness_percent){state.screenMutations=(state.screenMutations||0)+1;state.device.display.brightness_percent=payload.brightness_percent;state.device.display.revision++;}
      if(state.screenDrop){state.screenDrop=false;res.writeHead(200,{'Content-Type':'application/json'});res.end('{');return;}
      send(200,state.device.display);return;
    }
    if(req.url==='/api/lights'){
      if(payload.expected_revision!==state.device.lights.revision){send(409,{error:'Reload light settings'});return;}
      state.lightMutations++;state.device.lights.settings=payload.settings;state.device.lights.revision++;
      if(state.lightDrop){state.lightDrop=false;res.writeHead(200,{'Content-Type':'application/json'});res.end('{');return;}
      send(200,state.device.lights);return;
    }
    if(req.url==='/api/preview'){
      const preview=state.device.clock_ready?structuredClone(state.device.schedule):{state:'waiting_for_time'};
      state.previewRequested?.();
      if(state.previewWait)await state.previewWait;
      send(200,preview);return;
    }
    if(['/api/settings','/api/activate'].includes(req.url)){
      if(payload.expected_revision!==state.device.revision){send(409,{error:'Settings changed on another client; reload before saving'});return;}
      if(payload.settings.timezone===state.device.settings.timezone&&!payload.refresh_timezone)payload.settings.timezone_rules=structuredClone(state.device.settings.timezone_rules);
      state.mutations++;state.device.settings=payload.settings;state.device.revision++;
      if(req.url==='/api/activate'){state.device.setup='active';state.device.automatic_ready=state.device.clock_ready;}
      if(state.writeWait){state.writeRequested?.();await state.writeWait;}
      if(state.drop){state.drop=false;res.writeHead(200,{'Content-Type':'application/json'});res.end('{');return;}
      send(200,state.device);return;
    }
    if(req.url==='/api/skip'){
      if(payload.expected_revision!==state.device.revision||payload.occurrence.utc!==state.device.next.utc){send(409,{error:'Occurrence changed; reload status'});return;}
      state.device.skip={day:payload.occurrence.day,prayer:payload.occurrence.prayer};
    }else if(req.url==='/api/cancel-skip'){delete state.device.skip;}else if(req.url==='/api/stop'&&!state.stopStillPlaying){stopQuran(state.device);}
    if(state.actionDrop&&['/api/skip','/api/cancel-skip','/api/stop'].includes(req.url)){state.actionDrop=false;res.writeHead(200);res.end('{');return;}
    send(200,state.device);
  });
  try{
    server.listen(0,'127.0.0.1');
    await once(server,'listening');
  }catch(error){await auth.close();throw error;}
  return {state,url:`http://127.0.0.1:${server.address().port}`,close:async()=>{
    await new Promise(resolve=>{server.closeAllConnections();server.close(resolve);});await auth.close();
  }};
}
const apiRequests=new WeakMap();
async function requestsFinished(page){
 // Drain observed requests and allow a browser task boundary. Await the affected
 // UI outcome separately; network completion does not guarantee application.
 const pending=apiRequests.get(page);
 do{
  await Promise.all([...pending.values()].map(item=>item.promise));
  await page.evaluate(()=>new Promise(resolve=>{const channel=new MessageChannel();channel.port1.onmessage=()=>{channel.port1.close();channel.port2.close();resolve();};channel.port2.postMessage(null);}));
 }while(pending.size);
}
async function open(f,name,options={},controlledClock=false){
 let browser;
 async function cleanup(){
  try{await browser?.close();}finally{await f.close();}
 }
 try{
  browser=await ({chromium,webkit}[name]).launch({headless:true});
  return await openPage(f,browser,options,controlledClock,cleanup);
 }catch(error){await cleanup();throw error;}
}
async function openPage(f,browser,options,controlledClock,cleanup){
 const page=await browser.newPage({httpCredentials:{username:'admin',password:'browser test password'},...options});
 const proofRoot=process.env.OPENATHAN_UI_PROOF;
 const proof=proofRoot&&await mkdtemp(join(proofRoot,browser.browserType().name()+'-'));
 if(proof){
  console.log('Device UI proof',proof,f.url);
  await page.context().tracing.start({screenshots:true,snapshots:true});
 }
 const pending=new Map();apiRequests.set(page,pending);
 page.on('request',request=>{if(new URL(request.url()).pathname.startsWith('/api/'))pending.set(request,deferred());});
 for(const event of ['requestfinished','requestfailed'])page.on(event,request=>{pending.get(request)?.resolve();pending.delete(request);});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));if(controlledClock)await page.clock.install();await page.goto(f.url);
 // Finish startup traffic, then observe the rendered settings/setup outcome.
 await requestsFinished(page);
 await page.waitForFunction(()=>document.querySelector('#latitude').value!==''||document.querySelector('#setup-progress').hidden===false||document.querySelector('#readiness-text').textContent==='Saved storage unavailable');
 return {browser,page,errors,close:async()=>{
  try{
   if(proof){
    try{await page.screenshot({path:join(proof,'final.png'),fullPage:true});}
    finally{await page.context().tracing.stop({path:join(proof,'trace.zip')});}
   }
   assert.deepEqual(errors,[]);
  }finally{await cleanup();}
 }};
}
async function settings(page){await page.locator('[data-view="settings"]').click();}
async function slide(page,id,value){await page.locator('#'+id).evaluate((el,v)=>{el.value=v;el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));},String(value));}
async function saved(page,id){await page.waitForFunction(id=>/Saved/.test(document.querySelector('#'+id+'-feedback').textContent),id);}
async function refresh(page){await settings(page);await page.locator('#refresh').click();await page.locator('[data-view="today"]').click();}
function deferred(){let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};}
async function loseSkipResponseAndRestoreContact(f,page){
 f.state.actionDrop=true;f.state.failRead=true;await page.locator('#skip').click();
 await page.waitForFunction(()=>document.getElementById('action-feedback').textContent.includes('unconfirmed'));await requestsFinished(page);
 assert.ok(await page.locator('#connection-banner').isVisible());
 await page.route('**/api/status',route=>route.fulfill({status:503,json:{error:'Status temporarily unavailable'}}));
 f.state.failRead=false;await page.clock.runFor(4000);await requestsFinished(page);
 await page.locator('#connection-banner').waitFor({state:'hidden'});
 assert.ok(await page.locator('#connection-banner').isHidden());assert.ok(await page.locator('#skip').isDisabled());
}
function quranReciters(id=1,name='Alpha',next=null,total=1){
 return {reciters:[{id,name}],surahs:[{id:18,name:'Al-Kahf'}],next_offset:next,total};
}
async function requestStarted(signal){
 let timer;
 try{await Promise.race([signal.promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Device request did not start')),10000);})]);}
 finally{clearTimeout(timer);}
}
async function quranControls(page){
 await page.locator('[data-view=quran]').click();
 await page.waitForFunction(()=>!document.getElementById('quran-reciter').disabled);
 await page.locator('#quran-reciter').selectOption('1');
 await page.waitForFunction(()=>!document.getElementById('quran-surah').disabled);
 await page.locator('#quran-surah').selectOption('18');
}
function admitQuran(device,payload){
 if(payload.expected_playback_token!==device.quran.playback_token)return false;
 stopQuran(device);Object.assign(device.quran,{state:'loading',reciter:payload.reciter,edition:payload.edition,surah:payload.surah});return true;
}
async function mockQuranCatalog(page){
 await page.route('**/api/quran/catalog',route=>route.fulfill({json:{state:'ready',request:1,
  data:route.request().postDataJSON().kind==='editions'?{editions:[{id:9,name:'Edition',surahs:[18]}]}:quranReciters()}}));
}
function withAthan(f){
 const recording=(id,role,name,hash)=>({id,role,name,bytes:900000,sha256:hash.repeat(64),attribution:'Sample attribution',source:'https://example.org/recordings/'+id,license:'Sample license'});
 const recordings=[recording('regular-a','normal','Sample regular Athan A','a'),recording('regular-b','normal','Sample regular Athan B','b'),recording('fajr-a','fajr','Sample Fajr Athan A','c'),recording('fajr-b','fajr','Sample Fajr Athan B','d')];
 f.state.athan={schema:1,supported:true,revision:4,state:'idle',error:'',received_bytes:0,total_bytes:0,can_cancel:false,can_retry:false,
  installed:{normal:{...recordings[0]},fajr:{...recordings[2]}},requested:null,catalog:{state:'ready',version:'v1.0.0',error:'',recordings}};
}
async function athanSettings(page){
 await settings(page);
 await page.waitForFunction(()=>!document.getElementById('athan-normal').disabled);
}
for(const browserName of (process.env.OPENATHAN_TEST_BROWSERS||'chromium').split(',')){
 test(`${browserName}: authenticated Today is ready without writes`,async()=>{
  const f=await fixture(),o=await open(f,browserName),{page}=o;
  try{
   assert.equal(page.url(),f.url+'/');
   assert.ok(f.state.challenges.length && f.state.authenticated);
   assert.equal(await page.locator('#address').textContent(),'openathan-test.local');
   assert.equal(await page.locator('#readiness-text').textContent(),'Ready to play');
   await page.getByRole('button',{name:'Skip Asr today'}).waitFor({state:'visible'});
   assert.ok(await page.locator('#skip').isEnabled());
   assert.deepEqual(f.state.posts,[]);
  }finally{await o.close();}
 });
 test(`${browserName}: Athan recordings distinguish installed pair from explicit draft`,async()=>{
  const f=await fixture();withAthan(f);const o=await open(f,browserName,{viewport:{width:390,height:844}}),{page}=o;
  try{
   await athanSettings(page);
   assert.equal(await page.locator('#athan-installed-normal').textContent(),'Sample regular Athan A');
   assert.ok(await page.locator('#athan-install').isDisabled());
   await page.locator('#athan-normal').selectOption('regular-b');await page.locator('#athan-fajr').selectOption('fajr-b');
   assert.equal(f.state.posts.filter(p=>p.url.startsWith('/api/athan/')).length,0);
   if(process.env.OPENATHAN_ATHAN_SCREENSHOTS){
    for(const width of [390,320,1280]){
     await page.setViewportSize({width,height:1000});await page.evaluate(()=>scrollTo(0,0));await page.screenshot({path:join(process.env.OPENATHAN_ATHAN_SCREENSHOTS,`final-${width}.png`),fullPage:true});
     if(width<768)await page.locator('#athan-group').screenshot({path:join(process.env.OPENATHAN_ATHAN_SCREENSHOTS,`final-${width}-section.png`)});
    }
   }
   await page.locator('#athan-install').click();await page.waitForFunction(()=>document.getElementById('athan-status').textContent.includes('safe gap'));
   assert.deepEqual(f.state.posts.find(p=>p.url==='/api/athan/selection').payload,{schema:1,expected_revision:4,normal:'regular-b',fajr:'fajr-b'});
   assert.equal(await page.locator('#athan-installed-normal').textContent(),'Sample regular Athan A');assert.ok(await page.locator('#athan-cancel').isVisible());
   f.state.athan.state='restarting';f.state.athan.can_cancel=false;
   await page.locator('[data-view="today"]').click();await settings(page);
   await page.waitForFunction(()=>document.getElementById('athan-status').textContent.includes('Restarting'));
   assert.ok(await page.locator('#athan-normal').isDisabled());assert.ok(await page.locator('#athan-cancel').isHidden());
   assert.doesNotMatch(await page.locator('#athan-status').textContent(),/Recordings installed/);
   f.state.athan.state='ready';f.state.athan.installed.normal=f.state.athan.catalog.recordings[1];f.state.athan.installed.fajr=f.state.athan.catalog.recordings[3];f.state.athan.requested=null;
   await page.locator('[data-view="today"]').click();await settings(page);
   await page.waitForFunction(()=>document.getElementById('athan-installed-normal').textContent==='Sample regular Athan B');
   assert.match(await page.locator('#athan-status').textContent(),/installed · available offline/);
  }finally{await o.close();}
 });
 for(const state of ['restarting','idle'])test(`${browserName}: Athan ${state} read failure clears after healthy status`,async()=>{
  const f=await fixture();withAthan(f);const o=await open(f,browserName,{},true),{page}=o;
  try{
   await athanSettings(page);await requestsFinished(page);
   if(state==='restarting'){
    f.state.athan.state=state;f.state.athan.requested={normal:'regular-b',fajr:'fajr-b'};
    await page.locator('#refresh').click();
    await page.waitForFunction(()=>document.getElementById('athan-status').textContent.includes('Restarting the speaker'));
   }
   f.state.athanFailRead=true;await page.locator('#refresh').click();await requestsFinished(page);
   await page.locator('#athan-status.error').waitFor({state:'visible'});
   assert.match(await page.locator('#athan-status').textContent(),state==='restarting'?/Waiting for the speaker to reconnect/:/Recording status is unavailable/);
   assert.ok(await page.locator('#athan-catalog-refresh').isDisabled());
   f.state.athanFailRead=false;
   if(state==='restarting'){
    f.state.athan.state='ready';f.state.athan.requested=null;
    f.state.athan.installed.normal=f.state.athan.catalog.recordings[1];f.state.athan.installed.fajr=f.state.athan.catalog.recordings[3];
   }
   await page.locator('#refresh').click();await requestsFinished(page);
   await page.waitForFunction(()=>!document.getElementById('athan-catalog-refresh').disabled);
   assert.equal(await page.locator('#athan-installed-normal').textContent(),state==='restarting'?'Sample regular Athan B':'Sample regular Athan A');
   assert.match(await page.locator('#athan-status').textContent(),state==='restarting'?/Recordings installed · available offline/:/Choose recordings, then install them/);
  }finally{await o.close();}
 });
 test(`${browserName}: Athan catalog loads once and refreshes only explicitly`,async()=>{
  const f=await fixture();withAthan(f);f.state.athan.catalog.state='idle';const o=await open(f,browserName,{},true),{page}=o;
  try{
   assert.equal(f.state.athanReads,undefined);
   await athanSettings(page);await page.waitForFunction(()=>document.getElementById('athan-catalog-status').textContent==='Catalog v1.0.0');
   assert.equal(f.state.posts.filter(p=>p.url==='/api/athan/catalog').length,1);
   await page.locator('[data-view="today"]').click();const before=f.state.athanReads;
   await page.clock.runFor(10000);await requestsFinished(page);assert.equal(f.state.athanReads,before);
   await athanSettings(page);await page.clock.runFor(7000);await requestsFinished(page);
   assert.ok(f.state.athanReads>=before+2);assert.equal(f.state.posts.filter(p=>p.url==='/api/athan/catalog').length,1);
   await page.locator('#athan-catalog-refresh').click();await requestsFinished(page);
   assert.equal(f.state.posts.filter(p=>p.url==='/api/athan/catalog').length,2);
  }finally{await o.close();}
 });
 test(`${browserName}: Athan missing support and first-run setup hide recording controls`,async()=>{
  for(const mode of ['older','unsupported','setup']){
   const f=await fixture();if(mode!=='older')withAthan(f);if(mode==='unsupported')f.state.athan.supported=false;if(mode==='setup')f.state.device.setup='incomplete';
   const o=await open(f,browserName,{},true),{page}=o;
   try{
    if(mode!=='setup')await settings(page);await requestsFinished(page);await page.clock.runFor(9000);await requestsFinished(page);
    assert.ok(await page.locator('#athan-group').isHidden());assert.equal(f.state.athanReads,mode==='setup'?undefined:1);
    assert.equal(f.state.posts.filter(p=>p.url.startsWith('/api/athan/')).length,0);
   }finally{await o.close();}
  }
 });
 test(`${browserName}: Athan unknown installed IDs never select or install a catalog default`,async()=>{
  const f=await fixture();withAthan(f);Object.assign(f.state.athan.installed.normal,{id:'',name:'Installed regular Athan',sha256:''});Object.assign(f.state.athan.installed.fajr,{id:'legacy-fajr',name:'Installed Fajr Athan',sha256:''});
  const o=await open(f,browserName),{page}=o;
  try{
   await athanSettings(page);assert.equal(await page.locator('#athan-normal').inputValue(),'');assert.equal(await page.locator('#athan-fajr').inputValue(),'legacy-fajr');assert.ok(await page.locator('#athan-install').isDisabled());
   await page.locator('#athan-normal').selectOption('regular-b');assert.ok(await page.locator('#athan-install').isDisabled());
   await page.locator('#athan-fajr').selectOption('fajr-b');assert.ok(await page.locator('#athan-install').isEnabled());
   assert.equal(f.state.posts.length,0);
  }finally{await o.close();}
 });
 test(`${browserName}: Athan lost selection response requires GET before retry and preserves newer draft`,async()=>{
  const f=await fixture();withAthan(f);const o=await open(f,browserName,{},true),{page}=o;
  try{
   await athanSettings(page);await page.locator('#athan-normal').selectOption('regular-b');
   f.state.athanDrop=true;f.state.athanFailRead=true;await page.locator('#athan-install').click();
   await page.waitForFunction(()=>document.getElementById('athan-status').textContent.includes('outcome is unconfirmed'));await requestsFinished(page);
   assert.ok(await page.locator('#athan-install').isDisabled());assert.equal(f.state.posts.filter(p=>p.url==='/api/athan/selection').length,1);
   await page.locator('#athan-fajr').selectOption('fajr-b');
   f.state.athanFailRead=false;await page.locator('#refresh').click();await page.waitForFunction(()=>document.getElementById('athan-status').textContent.includes('safe gap'));
   assert.equal(await page.locator('#athan-fajr').inputValue(),'fajr-b');assert.match(await page.locator('#athan-requested').textContent(),/Sample Fajr Athan A/);
   assert.equal(f.state.posts.filter(p=>p.url==='/api/athan/selection').length,1);
   await page.locator('#athan-cancel').click();await page.waitForFunction(()=>document.getElementById('athan-cancel').hidden);
   assert.equal(await page.locator('#athan-normal').inputValue(),'regular-b');assert.equal(await page.locator('#athan-fajr').inputValue(),'fajr-b');
   await page.locator('#athan-install').click();await page.waitForFunction(()=>!document.getElementById('athan-cancel').hidden);
   const writes=f.state.posts.filter(p=>p.url==='/api/athan/selection');assert.equal(writes.length,2);assert.deepEqual(writes[1].payload,{schema:1,expected_revision:6,normal:'regular-b',fajr:'fajr-b'});
  }finally{await o.close();}
 });
 test(`${browserName}: Athan can adopt catalog identities when installed audio hashes already match`,async()=>{
  const f=await fixture();withAthan(f);f.state.athan.installed.normal.id='legacy-normal';f.state.athan.installed.fajr.id='legacy-fajr';
  const o=await open(f,browserName),{page}=o;
  try{
   await athanSettings(page);await page.locator('#athan-normal').selectOption('regular-a');await page.locator('#athan-fajr').selectOption('fajr-a');
   assert.ok(await page.locator('#athan-install').isEnabled());await page.locator('#athan-install').click();await page.waitForFunction(()=>!document.getElementById('athan-requested').hidden);
   assert.deepEqual(f.state.posts.find(p=>p.url==='/api/athan/selection').payload,{schema:1,expected_revision:4,normal:'regular-a',fajr:'fajr-a'});
   assert.equal(f.state.athan.installed.normal.id,'legacy-normal');
  }finally{await o.close();}
 });
 test(`${browserName}: Athan unavailable storage cannot resolve an uncertain persisted installation`,async()=>{
  const f=await fixture();withAthan(f);const o=await open(f,browserName,{},true),{page}=o;let attempts=0;
  try{
   await athanSettings(page);await page.locator('#athan-normal').selectOption('regular-b');await page.locator('#athan-fajr').selectOption('fajr-b');
   const durable={...structuredClone(f.state.athan),revision:5,state:'waiting',requested:{normal:'regular-b',fajr:'fajr-b'},can_cancel:true};
   await page.route('**/api/athan/selection',async route=>{
    attempts++;f.state.athan.state='unavailable';f.state.athan.error='Recording storage could not be read';
    await route.fulfill({status:503,contentType:'application/json',body:'{'});
   });
   await page.locator('#athan-install').click();await page.waitForFunction(()=>document.getElementById('athan-status').textContent.includes('storage is unavailable'));await requestsFinished(page);
   assert.match(await page.locator('#athan-status').textContent(),/outcome is unconfirmed/);assert.doesNotMatch(await page.locator('#athan-status').textContent(),/was not queued/);
   for(const id of ['athan-install','athan-retry','athan-cancel','athan-catalog-refresh'])assert.ok(await page.locator('#'+id).isDisabled());
   await page.clock.runFor(7000);await requestsFinished(page);assert.equal(attempts,1);assert.match(await page.locator('#athan-status').textContent(),/outcome is unconfirmed/);
   f.state.athan=durable;await page.locator('#refresh').click();await page.waitForFunction(()=>document.getElementById('athan-status').textContent.includes('safe gap'));
   assert.equal(attempts,1);assert.ok(await page.locator('#athan-install').isHidden());assert.ok(await page.locator('#athan-cancel').isEnabled());
   assert.equal(await page.locator('#athan-normal').inputValue(),'regular-b');assert.equal(await page.locator('#athan-fajr').inputValue(),'fajr-b');assert.match(await page.locator('#athan-requested').textContent(),/Sample regular Athan B/);
  }finally{await o.close();}
 });
 test(`${browserName}: Athan stale poll cannot regress accepted installation`,async()=>{
  const f=await fixture();withAthan(f);const o=await open(f,browserName,{},true),{page}=o;const gate=deferred(),started=deferred();
  try{
   await athanSettings(page);await page.locator('#athan-normal').selectOption('regular-b');
   const old=structuredClone(f.state.athan);await page.route('**/api/athan',async route=>{started.resolve();await gate.promise;await route.fulfill({json:old});});
   await page.locator('#refresh').click();await requestStarted(started);
   await page.locator('#athan-install').click();await page.waitForFunction(()=>document.getElementById('athan-status').textContent.includes('safe gap'));
   gate.resolve();await requestsFinished(page);
   assert.match(await page.locator('#athan-status').textContent(),/safe gap/);assert.ok(await page.locator('#athan-cancel').isEnabled());assert.equal(await page.locator('#athan-normal').inputValue(),'regular-b');
  }finally{gate.resolve();await o.close();}
 });
 test(`${browserName}: Athan revision conflict preserves draft and retries only after review`,async()=>{
  const f=await fixture();withAthan(f);const o=await open(f,browserName,{},true),{page}=o;
  try{
   await athanSettings(page);await page.locator('#athan-normal').selectOption('regular-b');f.state.athan.revision++;
   await page.locator('#athan-install').click();await page.waitForFunction(()=>document.getElementById('athan-status').textContent.includes('draft is kept'));await requestsFinished(page);
   assert.equal(await page.locator('#athan-normal').inputValue(),'regular-b');assert.equal(f.state.posts.filter(p=>p.url==='/api/athan/selection').length,1);
   assert.ok(await page.locator('#athan-install').isEnabled());await page.locator('#athan-install').click();await page.waitForFunction(()=>document.getElementById('athan-status').textContent.includes('safe gap'));
   assert.equal(f.state.posts.filter(p=>p.url==='/api/athan/selection')[1].payload.expected_revision,5);
  }finally{await o.close();}
 });
 test(`${browserName}: Athan retry and cancellation follow observed capabilities`,async()=>{
  const f=await fixture();withAthan(f);Object.assign(f.state.athan,{state:'repair_needed',can_retry:false,requested:{normal:'regular-b',fajr:'fajr-b'}});const o=await open(f,browserName),{page}=o;
  try{
   await athanSettings(page);assert.match(await page.locator('#athan-status').textContent(),/internet to repair/);assert.ok(await page.locator('#athan-retry').isHidden());assert.ok(await page.locator('#athan-install').isHidden());
   f.state.athan.can_retry=true;await page.locator('#refresh').click();await page.locator('#athan-retry').waitFor({state:'visible'});
   await page.locator('#athan-retry').click();await page.waitForFunction(()=>document.getElementById('athan-status').textContent.includes('safe gap'));assert.equal(f.state.posts.filter(p=>p.url==='/api/athan/retry').length,1);
   Object.assign(f.state.athan,{state:'downloading',received_bytes:500,total_bytes:1000});await page.locator('#refresh').click();await page.waitForFunction(()=>document.getElementById('athan-status').textContent.includes('50%'));assert.ok(await page.locator('#athan-cancel').isVisible());
   f.state.athan.state='installing';f.state.athan.can_cancel=false;await page.locator('#refresh').click();await page.waitForFunction(()=>document.getElementById('athan-status').textContent.includes('Installing recordings'));
   assert.ok(await page.locator('#athan-cancel').isHidden());assert.ok(await page.locator('#athan-retry').isHidden());assert.ok(await page.locator('#athan-normal').isDisabled());assert.ok(await page.locator('#athan-catalog-refresh').isDisabled());
  }finally{await o.close();}
 });
 test(`${browserName}: Athan refresh retains missing draft IDs and renders external text safely`,async()=>{
  const f=await fixture();withAthan(f);f.state.athan.catalog.recordings[1].name='<img src=x onerror=alert(1)>';f.state.athan.catalog.recordings[1].attribution='<script>unsafe()</script>';f.state.athan.catalog.recordings[1].source='javascript:alert(1)';
  const o=await open(f,browserName),{page}=o;
  try{
   await athanSettings(page);await page.locator('#athan-normal').selectOption('regular-b');assert.equal(await page.locator('#athan-normal option:checked').textContent(),'<img src=x onerror=alert(1)>');assert.equal(await page.locator('#athan-normal-credit a').count(),0);assert.equal(await page.locator('#athan-normal-credit script').count(),0);
   f.state.athan.catalog.recordings=f.state.athan.catalog.recordings.filter(r=>r.id!=='regular-b');await page.locator('#athan-catalog-refresh').click();await requestsFinished(page);
   assert.equal(await page.locator('#athan-normal').inputValue(),'regular-b');assert.equal(await page.locator('#athan-normal option:checked').textContent(),'<img src=x onerror=alert(1)>');assert.ok(await page.locator('#athan-install').isDisabled());
   f.state.athan.catalog.state='failed';f.state.athan.catalog.error='Connection unavailable';await page.locator('#refresh').click();await page.waitForFunction(()=>document.getElementById('athan-catalog-status').textContent.includes('Connection unavailable'));
   assert.equal(await page.locator('#athan-normal').inputValue(),'regular-b');assert.ok(await page.locator('#athan-catalog-refresh').isEnabled());
  }finally{await o.close();}
 });
 test(`${browserName}: Athan long names fit narrow screens and enlarged keyboard controls`,async()=>{
  const f=await fixture();withAthan(f);for(const r of f.state.athan.catalog.recordings)r.name='Sample recording with a long name for narrow screens and enlarged text';f.state.athan.installed.normal.name='Installed sample recording with a long name for narrow screens and enlarged text';
  const o=await open(f,browserName,{viewport:{width:390,height:844}}),{page}=o;
  try{
   await athanSettings(page);await page.locator('#athan-normal').selectOption('regular-b');
   for(const width of [390,320,1280]){
    await page.setViewportSize({width,height:844});await page.evaluate(()=>document.documentElement.style.fontSize='32px');
    await page.locator('#athan-normal').focus();
    for(let step=0;step<3;step++){await page.keyboard.press('Tab');if(await page.evaluate(()=>document.activeElement.id==='athan-fajr'))break;}
    assert.equal(await page.evaluate(()=>document.activeElement.id),'athan-fajr');
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    const field=await page.locator('#athan-fajr').boundingBox();assert.ok(field.width<=width && field.height>=44);
    assert.equal(await page.locator('#athan-fajr').evaluate(el=>getComputedStyle(el.parentElement).outlineStyle),'solid');
    if(process.env.OPENATHAN_ATHAN_SCREENSHOTS){await page.evaluate(()=>scrollTo(0,0));await page.screenshot({path:join(process.env.OPENATHAN_ATHAN_SCREENSHOTS,`final-${width}-200-text.png`),fullPage:true});}
   }
  }finally{await o.close();}
 });
 function withAutomatic(f){f.state.device.firmware={version:'v0.2.0',state:'idle',updates_enabled:true,supported:true,last_check:100,result:'',error:'',
   automatic_updates:{schema:1,revision:0,enabled:true,application:'applied',supported:true,skipped_version:'',release_skipped:false}};}
 test(`${browserName}: automatic updates default on, persist and reconcile a dropped save`,async()=>{
  const f=await fixture();withAutomatic(f);const o=await open(f,browserName,{viewport:{width:390,height:844}}),{page}=o;
  try{
   await settings(page);assert.ok(await page.locator('#automatic-updates-enabled').isChecked());
   assert.match(await page.locator('#firmware-status').textContent(),/checks daily/);
   if(process.env.OPENATHAN_AUTO_SCREENSHOTS){await page.locator('#firmware-section').scrollIntoViewIfNeeded();await page.screenshot({path:join(process.env.OPENATHAN_AUTO_SCREENSHOTS,browserName+'-phone.png')});await page.setViewportSize({width:1280,height:900});await page.screenshot({path:join(process.env.OPENATHAN_AUTO_SCREENSHOTS,browserName+'-desktop.png')});}
   await page.locator('#automatic-updates-enabled').uncheck();await saved(page,'automatic-updates');
   assert.equal(f.state.automaticMutations,1);assert.equal(f.state.device.firmware.automatic_updates.enabled,false);
   await page.reload();await requestsFinished(page);await settings(page);assert.ok(!(await page.locator('#automatic-updates-enabled').isChecked()));
   f.state.firmwareDrop=true;await page.locator('#automatic-updates-enabled').check();await saved(page,'automatic-updates');
   assert.equal(f.state.automaticMutations,2);assert.ok(await page.locator('#automatic-updates-enabled').isChecked());
   await page.setViewportSize({width:320,height:640});await page.evaluate(()=>document.documentElement.style.fontSize='32px');
   await page.locator('#automatic-updates-enabled').scrollIntoViewIfNeeded();
   assert.ok(await page.locator('#automatic-updates-enabled').isEnabled());
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  }finally{await o.close();}
 });
 test(`${browserName}: automatic updates opt-out cancels its download and keeps manual installation`,async()=>{
  const f=await fixture();withAutomatic(f);Object.assign(f.state.device.firmware,{state:'downloading',queue_source:'automatic',queued_version:'v0.3.0',available:{version:'v0.3.0'},received:20,total:100});
  const o=await open(f,browserName),{page}=o;
  try{
   await settings(page);assert.ok(await page.locator('#automatic-updates-enabled').isEnabled());
   await page.locator('#automatic-updates-enabled').uncheck();await saved(page,'automatic-updates');
   assert.equal(f.state.device.firmware.state,'idle');assert.ok(await page.locator('#firmware-install').isVisible());
   await page.locator('#firmware-install').click();await page.waitForFunction(()=>document.getElementById('firmware-status').textContent.includes('Update queued'));
   assert.equal(f.state.device.firmware.queue_source,'manual');assert.equal(f.state.device.firmware.automatic_updates.enabled,false);
   f.state.device.firmware.automatic_updates.release_skipped=true;await page.locator('#firmware-cancel').click();
   await page.locator('#firmware-skipped').waitFor({state:'visible'});assert.match(await page.locator('#firmware-skipped').textContent(),/manually/);
  }finally{await o.close();}
 });
 test(`${browserName}: automatic updates uncertain save requires readback before another write`,async()=>{
  const f=await fixture();withAutomatic(f);const o=await open(f,browserName),{page}=o;
  try{
   await settings(page);f.state.firmwareDrop=true;f.state.failRead=true;
   await page.locator('#automatic-updates-enabled').uncheck();
   await page.waitForFunction(()=>document.getElementById('automatic-updates-feedback').textContent.includes('before another write'));
   assert.equal(f.state.automaticMutations,1);f.state.failRead=false;await page.locator('#refresh').click();await requestsFinished(page);
   assert.equal(f.state.automaticMutations,1);await page.locator('#automatic-updates-recovery button').first().click();
   await page.waitForFunction(()=>document.getElementById('automatic-updates-recovery').hidden);
   assert.ok(!(await page.locator('#automatic-updates-enabled').isChecked()));assert.equal(f.state.automaticMutations,1);
  }finally{await o.close();}
 });
 test(`${browserName}: automatic updates stale save cannot overwrite a newer preference`,async()=>{
  const f=await fixture();withAutomatic(f);const o=await open(f,browserName),{page}=o;const gate=deferred(),started=deferred();let attempts=0;
  try{
   await settings(page);await page.route('**/api/firmware/automatic',async route=>{
    attempts++;
    const preference=f.state.device.firmware.automatic_updates;preference.enabled=false;preference.revision=1;
    const raw=structuredClone(f.state.device.firmware);started.resolve();await gate.promise;await route.fulfill({status:200,json:raw});
   });
   await page.locator('#automatic-updates-enabled').uncheck();await requestStarted(started);
   Object.assign(f.state.device.firmware.automatic_updates,{enabled:true,revision:2});
   f.state.device.firmware.version='v0.2.1';await page.locator('#refresh').click();
   await page.waitForFunction(()=>document.getElementById('firmware-version').textContent.includes('v0.2.1'));
   gate.resolve();await page.locator('#automatic-updates-recovery').waitFor({state:'visible'});
   await page.locator('#automatic-updates-recovery button').last().click();
   await page.waitForFunction(()=>document.getElementById('automatic-updates-recovery').hidden);
   assert.ok(await page.locator('#automatic-updates-enabled').isChecked());
   assert.equal(attempts,1);
  }finally{gate.resolve();await o.close();}
 });
 test(`${browserName}: automatic updates hides unsupported controls and isolates its storage fault`,async()=>{
  const f=await fixture();f.state.device.firmware={version:'v0.2.0',state:'idle'};const o=await open(f,browserName),{page}=o;
  try{
   await settings(page);assert.ok(await page.locator('#automatic-updates-group').isHidden());
   withAutomatic(f);f.state.device.firmware.supported=false;await page.locator('#refresh').click();await requestsFinished(page);
   assert.ok(await page.locator('#automatic-updates-group').isHidden());
   f.state.device.firmware.supported=true;delete f.state.device.firmware.automatic_updates.enabled;
   f.state.device.firmware.automatic_updates.application='storage_fault';await page.locator('#refresh').click();await requestsFinished(page);
   assert.ok(await page.locator('#automatic-updates-enabled').isDisabled());assert.match(await page.locator('#automatic-updates-feedback').textContent(),/storage/);
   await slide(page,'settings-volume',40);await saved(page,'preferences');assert.equal(f.state.device.settings.volume,40);
  }finally{await o.close();}
 });
 for(const code of [409,503])test(`${browserName}: automatic updates failed cancellation ${code} retains queued status`,async()=>{
  const f=await fixture();withAutomatic(f);
  Object.assign(f.state.device.firmware,{state:'queued',queued_version:'v0.3.0',queue_source:'automatic',available:{version:'v0.3.0',bytes:512}});
  const message=code===503?'Automatic update storage is unavailable; restart before canceling':'Update selection is unresolved; wait for status before canceling';
  const o=await open(f,browserName),{page}=o;let attempts=0;
  try{
   await settings(page);
   await page.route('**/api/firmware/cancel',async route=>{
    attempts++;f.state.device.firmware.error=message;
    await route.fulfill({status:code,json:{error:message}});
   });
   await page.locator('#firmware-cancel').click();
   await page.waitForFunction(message=>document.getElementById('firmware-status').textContent.includes(message),message);
   assert.match(await page.locator('#firmware-version').textContent(),/Queued: v0.3.0/);
   assert.ok(await page.locator('#firmware-cancel').isVisible());assert.ok(await page.locator('#firmware-install').isHidden());
   assert.equal(f.state.device.firmware.state,'queued');assert.equal(attempts,1);
   await slide(page,'settings-volume',40);await saved(page,'preferences');assert.equal(f.state.device.settings.volume,40);
  }finally{await o.close();}
 });
 test(`${browserName}: interrupted verification keeps cancellation available`,async()=>{
  const f=await fixture();withAutomatic(f);
  Object.assign(f.state.device.firmware,{state:'failed',queued_version:'v0.3.0',error:'Interrupted firmware verification must be canceled before another installation'});
  const o=await open(f,browserName),{page}=o;
  try{
   await settings(page);assert.ok(await page.locator('#firmware-cancel').isVisible());
   await page.locator('#firmware-cancel').click();
   await page.waitForFunction(()=>document.getElementById('firmware-cancel').hidden);
   assert.equal(f.state.device.firmware.queued_version,'');assert.equal(f.state.device.firmware.state,'idle');
   assert.equal(f.state.posts.filter(p=>p.url==='/api/firmware/cancel').length,1);
  }finally{await o.close();}
 });
 function withName(f,name=''){f.state.device.speaker_name={schema:1,revision:1,name,application:'applied'};}
 async function nameConflict(f,page,name='Guest room'){
  await settings(page);await page.locator('#speaker-name').fill(name);
  f.state.device.speaker_name.name='Upstairs';f.state.device.speaker_name.revision++;
  await page.locator('#refresh').click();await requestsFinished(page);
  await page.waitForFunction(()=>document.querySelector('#name-feedback').textContent.includes('another client'));
 }
 test(`${browserName}: speaker name saves explicitly, keeps drafts and clears to default`,async()=>{
  const f=await fixture();withName(f);const o=await open(f,browserName),{page}=o;
  try{
   await settings(page);await page.locator('#speaker-name').fill('  غرفة النوم 🕌  ');
   await page.locator('#time-format').selectOption('12');await saved(page,'format');
   assert.equal(f.state.posts.filter(p=>p.url==='/api/speaker-name').length,0);
   await refresh(page);await settings(page);assert.equal(await page.locator('#speaker-name').inputValue(),'  غرفة النوم 🕌  ');
   assert.equal(await page.locator('#speaker-heading').textContent(),'OpenAthan');
   await page.locator('#save-speaker-name').click();await saved(page,'name');
   assert.equal(f.state.device.speaker_name.name,'غرفة النوم 🕌');assert.equal(f.state.mutations,0);
   assert.equal(await page.title(),'غرفة النوم 🕌 · OpenAthan');assert.equal(await page.locator('#address').textContent(),'openathan-test.local');
   await page.reload();await settings(page);assert.equal(await page.locator('#speaker-name').inputValue(),'غرفة النوم 🕌');
   await page.locator('#speaker-name').fill('');await page.locator('#speaker-name').press('Enter');await saved(page,'name');
   assert.equal(await page.title(),'OpenAthan · Device settings');assert.equal(await page.locator('#speaker-heading').textContent(),'OpenAthan');
  }finally{await o.close();}
 });
 for(const [submitted,later] of [['  Living room  ','Guest room'],['Living room','Bedroom'],['  ','Guest room']])test(`${browserName}: speaker name queued Save captures ${JSON.stringify(submitted)} before later ${JSON.stringify(later)} input`,async()=>{
  const f=await fixture();withName(f,'Bedroom');const o=await open(f,browserName),{page}=o,gate=deferred(),started=deferred();
  try{
   await settings(page);
   await page.route('**/api/time-format',async route=>{if(route.request().method()==='POST'){started.resolve();await gate.promise;}await route.continue();});
   await page.locator('#time-format').selectOption('12');await requestStarted(started);
   await page.locator('#speaker-name').fill(submitted);await page.locator('#save-speaker-name').click();
   await page.locator('#speaker-name').fill(later);
   assert.ok(await page.locator('#speaker-name').isEnabled());assert.ok(await page.locator('#save-speaker-name').isDisabled());
   assert.equal(f.state.posts.filter(p=>p.url==='/api/speaker-name').length,0);
   gate.resolve();
   await page.waitForFunction(name=>document.querySelector('#speaker-heading').textContent===(name||'OpenAthan'),submitted.trim());await requestsFinished(page);
   const posts=f.state.posts.filter(p=>p.url==='/api/speaker-name');assert.equal(posts.length,1);
   assert.deepEqual(posts[0].payload,{schema:1,expected_revision:1,name:submitted.trim()});
   assert.equal(f.state.device.speaker_name.name,submitted.trim());assert.equal(await page.locator('#speaker-name').inputValue(),later);
   assert.match(await page.locator('#name-feedback').textContent(),/Unsaved/);
   await page.locator('#save-speaker-name').click();await saved(page,'name');
   assert.equal(f.state.device.speaker_name.name,later);assert.equal(f.state.posts.filter(p=>p.url==='/api/speaker-name').length,2);
  }finally{gate.resolve();await o.close();}
 });
 for(const outcome of ['conflict','lost response','unavailable readback'])test(`${browserName}: speaker name queued Save preserves later input after ${outcome}`,async()=>{
  const f=await fixture();withName(f,'Bedroom');const o=await open(f,browserName),{page}=o,gate=deferred(),started=deferred();
  try{
   await settings(page);
   await page.route('**/api/time-format',async route=>{if(route.request().method()==='POST'){started.resolve();await gate.promise;}await route.continue();});
   await page.locator('#time-format').selectOption('12');await requestStarted(started);
   await page.locator('#speaker-name').fill('Living room');await page.locator('#save-speaker-name').click();
   await page.locator('#speaker-name').fill('Guest room');
   if(outcome==='conflict'){f.state.device.speaker_name.name='Upstairs';f.state.device.speaker_name.revision++;}
   else{f.state.nameDrop=true;f.state.nameFailRead=outcome==='unavailable readback';}
   gate.resolve();
   if(outcome==='lost response')await page.waitForFunction(()=>document.querySelector('#speaker-heading').textContent==='Living room');
   else await page.waitForFunction(outcome=>document.querySelector('#name-feedback').textContent.includes(outcome==='conflict'?'another client':'before another write'),outcome);
   await requestsFinished(page);
   assert.equal(f.state.posts.filter(p=>p.url==='/api/speaker-name').length,1);
   assert.equal(await page.locator('#speaker-name').inputValue(),'Guest room');
   if(outcome==='unavailable readback'){
    f.state.nameFailRead=false;await page.locator('#name-recovery button',{hasText:'Check saved state'}).click();
    await page.waitForFunction(()=>document.querySelector('#name-feedback').textContent.includes('choose which values'));await requestsFinished(page);
    assert.equal(f.state.posts.filter(p=>p.url==='/api/speaker-name').length,1);
    assert.equal(await page.locator('#speaker-name').inputValue(),'Guest room');
   }
   if(outcome==='lost response'){
    assert.match(await page.locator('#name-feedback').textContent(),/Unsaved/);await page.locator('#save-speaker-name').click();
   }else{
    assert.ok(await page.locator('#save-speaker-name').isDisabled());
    await page.locator('#name-recovery button',{hasText:'Retry with my edits'}).click();
   }
   await saved(page,'name');assert.equal(f.state.device.speaker_name.name,'Guest room');
   assert.equal(f.state.posts.filter(p=>p.url==='/api/speaker-name').length,2);
  }finally{gate.resolve();await o.close();}
 });
 test(`${browserName}: speaker name during setup never activates prayer settings`,async()=>{
  const f=await fixture();withName(f);f.state.device.setup='incomplete';const o=await open(f,browserName),{page}=o;
  try{
   assert.ok(await page.locator('#speaker-name-group').isVisible());assert.ok(await page.locator('#speaker-name').isEnabled());
   await page.locator('#speaker-name').fill('Living room');await page.locator('#save-speaker-name').click();await saved(page,'name');
   assert.equal(f.state.device.setup,'incomplete');assert.equal(f.state.mutations,0);
   await page.locator('#latitude').fill('43');await page.locator('#longitude').fill('-79');await page.locator('#timezone').fill('UTC');await page.locator('#setup-next').click();
   assert.ok(await page.locator('#speaker-name-group').isHidden());await page.locator('#setup-back').click();assert.ok(await page.locator('#speaker-name-group').isVisible());
   assert.equal(await page.locator('#speaker-name').inputValue(),'Living room');
  }finally{await o.close();}
 });
 test(`${browserName}: speaker name validates limits and renders text safely`,async()=>{
  const f=await fixture();withName(f);const o=await open(f,browserName),{page}=o;
  try{
   await settings(page);
   for(const value of ['a'.repeat(33),'🕌'.repeat(33),'a'+String.fromCharCode(127)+'b']){
    await page.locator('#speaker-name').fill(value);await page.locator('#save-speaker-name').click();assert.equal(f.state.posts.filter(p=>p.url==='/api/speaker-name').length,0);
   }
   await page.locator('#speaker-name').fill('🕌'.repeat(32));await page.locator('#save-speaker-name').click();await saved(page,'name');
   await page.locator('#speaker-name').fill('<img src=x onerror=alert(1)>');await page.locator('#save-speaker-name').click();await saved(page,'name');
   assert.equal(await page.locator('#speaker-heading').textContent(),'<img src=x onerror=alert(1)>');assert.equal(await page.locator('#speaker-heading img').count(),0);
  }finally{await o.close();}
 });
 for(const fault of ['name','prayer'])test(`${browserName}: speaker name ${fault} storage fault stays independent`,async()=>{
  const f=await fixture();withName(f,'Bedroom');
  if(fault==='name')f.state.device.speaker_name.application='storage_fault';else f.state.device.application='storage_fault';
  const o=await open(f,browserName),{page}=o;
  try{
   await settings(page);
   if(fault==='name'){assert.ok(await page.locator('#speaker-name').isDisabled());assert.ok(await page.locator('#time-format').isEnabled());assert.equal(await page.locator('#speaker-heading').textContent(),'Bedroom');}
   else{await page.locator('#speaker-name').fill('Guest room');await page.locator('#save-speaker-name').click();await saved(page,'name');assert.equal(f.state.mutations,0);}
  }finally{await o.close();}
 });
 test(`${browserName}: speaker name conflict keeps draft until explicit recovery`,async()=>{
  const f=await fixture();withName(f,'Bedroom');const o=await open(f,browserName),{page}=o;
  try{
   await settings(page);f.state.device.speaker_name.name='Upstairs';f.state.device.speaker_name.revision++;
   await page.locator('#speaker-name').fill('Guest room');await page.locator('#save-speaker-name').click();
   await page.waitForFunction(()=>document.querySelector('#name-feedback').textContent.includes('another client'));
   assert.equal(await page.locator('#speaker-name').inputValue(),'Guest room');assert.equal(await page.locator('#speaker-heading').textContent(),'Upstairs');
   await page.locator('#name-recovery button',{hasText:'Retry with my edits'}).click();await saved(page,'name');assert.equal(f.state.device.speaker_name.name,'Guest room');
  }finally{await o.close();}
 });
 for(const conflict of ['poll','save'])test(`${browserName}: speaker name retry saves an unreleased ${conflict} conflict draft`,async()=>{
  const f=await fixture();withName(f,'Bedroom');const o=await open(f,browserName),{page}=o;
  try{
   if(conflict==='poll')await nameConflict(f,page);
   else{
    await settings(page);f.state.device.speaker_name.name='Upstairs';f.state.device.speaker_name.revision++;
    await page.locator('#speaker-name').fill('First draft');await page.locator('#save-speaker-name').click();
    await page.waitForFunction(()=>document.querySelector('#name-feedback').textContent.includes('another client'));
    await page.locator('#speaker-name').fill('Guest room');
   }
   const before=f.state.posts.length;
   await page.locator('#name-recovery button',{hasText:'Retry with my edits'}).click();await saved(page,'name');
   const posts=f.state.posts.slice(before);assert.equal(posts.length,1);
   assert.deepEqual(posts[0].payload,{schema:1,expected_revision:2,name:'Guest room'});
   assert.equal(f.state.device.speaker_name.name,'Guest room');assert.equal(await page.locator('#speaker-heading').textContent(),'Guest room');
  }finally{await o.close();}
 });
 for(const stage of ['readback','queued','save'])test(`${browserName}: speaker name retry preserves later edits during ${stage}`,async()=>{
  const f=await fixture();withName(f,'Bedroom');const o=await open(f,browserName),{page}=o,gate=deferred(),started=deferred();
  try{
   await nameConflict(f,page);
   if(stage==='queued'){
    await page.route('**/api/time-format',async route=>{if(route.request().method()==='POST'){started.resolve();await gate.promise;}await route.continue();});
    await page.locator('#time-format').selectOption('12');await requestStarted(started);
   }else await page.route('**/api/speaker-name',async route=>{
    if(route.request().method()===(stage==='readback'?'GET':'POST')){started.resolve();await gate.promise;}
    await route.continue();
   });
   await page.locator('#name-recovery button',{hasText:'Retry with my edits'}).click();
   if(stage==='queued')await page.locator('#name-recovery').waitFor({state:'hidden'});else await requestStarted(started);
   // Even returning to the currently confirmed value is a newer, unsaved edit.
   await page.locator('#speaker-name').fill('Upstairs');gate.resolve();
   await page.waitForFunction(()=>document.querySelector('#speaker-heading').textContent==='Guest room');await requestsFinished(page);
   assert.equal(await page.locator('#speaker-name').inputValue(),'Upstairs');
   assert.equal(f.state.posts.filter(p=>p.url==='/api/speaker-name').length,1);
   assert.match(await page.locator('#name-feedback').textContent(),/Unsaved/);
   await page.locator('#save-speaker-name').click();await saved(page,'name');
   assert.equal(f.state.device.speaker_name.name,'Upstairs');assert.equal(f.state.posts.filter(p=>p.url==='/api/speaker-name').length,2);
  }finally{gate.resolve();await o.close();}
 });
 test(`${browserName}: speaker name retry validates and normalizes the draft`,async()=>{
  const f=await fixture();withName(f,'Bedroom');const o=await open(f,browserName),{page}=o;
  try{
   await nameConflict(f,page);
   for(const value of ['a'.repeat(33),'🕌'.repeat(33),'a'+String.fromCharCode(127)+'b']){
    await page.locator('#speaker-name').fill(value);await page.locator('#name-recovery button',{hasText:'Retry with my edits'}).click();
    assert.equal(f.state.posts.length,0);assert.equal(await page.locator('#speaker-name').inputValue(),value);
    assert.ok(await page.locator('#speaker-name').evaluate(el=>!el.validity.valid));
   }
   for(const name of ['  غرفة النوم 🕌  ','🕌'.repeat(32),'']){
    await nameConflict(f,page,name);await page.locator('#name-recovery button',{hasText:'Retry with my edits'}).click();await saved(page,'name');
    assert.equal(f.state.device.speaker_name.name,name.trim());
   }
   assert.equal(f.state.posts.length,3);
  }finally{await o.close();}
 });
 for(const fault of ['unavailable','stale','storage'])test(`${browserName}: speaker name retry does not write after ${fault} readback`,async()=>{
  const f=await fixture();withName(f,'Bedroom');const o=await open(f,browserName),{page}=o;
  try{
   await nameConflict(f,page);
   await page.route('**/api/speaker-name',route=>route.fulfill(fault==='unavailable'?{status:503,json:{error:'Unavailable'}}:
    {json:{...f.state.device.speaker_name,...(fault==='stale'?{revision:1,name:'Bedroom'}:{application:'storage_fault'})}}));
   await page.locator('#name-recovery button',{hasText:'Retry with my edits'}).click();await requestsFinished(page);
   assert.equal(f.state.posts.length,0);assert.equal(await page.locator('#speaker-name').inputValue(),'Guest room');
   assert.ok(await page.locator('#save-speaker-name').isDisabled());assert.ok(await page.locator('#name-recovery').isVisible());
  }finally{await o.close();}
 });
 test(`${browserName}: speaker name retry acknowledges an already persisted name without writing`,async()=>{
  const f=await fixture();withName(f,'Bedroom');const o=await open(f,browserName),{page}=o;
  try{
   await nameConflict(f,page);f.state.device.speaker_name.name='Guest room';f.state.device.speaker_name.revision++;
   await page.locator('#name-recovery button',{hasText:'Retry with my edits'}).click();await saved(page,'name');
   assert.equal(f.state.posts.length,0);assert.equal(await page.locator('#speaker-heading').textContent(),'Guest room');
   assert.ok(await page.locator('#save-speaker-name').isDisabled());
  }finally{await o.close();}
 });
 test(`${browserName}: speaker name Use saved values preserves edits typed during recovery`,async()=>{
  const f=await fixture();withName(f,'Bedroom');const o=await open(f,browserName),{page}=o,gate=deferred(),started=deferred();
  try{
   await nameConflict(f,page);
   await page.route('**/api/speaker-name',async route=>{started.resolve();await gate.promise;await route.continue();});
   await page.locator('#name-recovery button',{hasText:'Use saved values'}).click();await requestStarted(started);
   await page.locator('#speaker-name').fill('Living room');gate.resolve();await requestsFinished(page);
   await page.locator('#name-recovery').waitFor({state:'hidden'});
   assert.equal(f.state.posts.length,0);assert.equal(await page.locator('#speaker-name').inputValue(),'Living room');
   assert.equal(await page.locator('#speaker-heading').textContent(),'Upstairs');assert.match(await page.locator('#name-feedback').textContent(),/Unsaved/);
  }finally{gate.resolve();await o.close();}
 });
 test(`${browserName}: speaker name retry conflict needs a fresh explicit retry`,async()=>{
  const f=await fixture();withName(f,'Bedroom');const o=await open(f,browserName),{page}=o;
  try{
   await nameConflict(f,page);
   await page.route('**/api/speaker-name',async route=>{
    if(route.request().method()==='POST'){f.state.device.speaker_name.name='Kitchen';f.state.device.speaker_name.revision++;}
    await route.continue();
   });
   await page.locator('#name-recovery button',{hasText:'Retry with my edits'}).click();await requestsFinished(page);
   await page.waitForFunction(()=>document.querySelector('#speaker-heading').textContent==='Kitchen');
   assert.equal(f.state.posts.length,1);assert.equal(await page.locator('#speaker-name').inputValue(),'Guest room');
   assert.ok(await page.locator('#save-speaker-name').isDisabled());assert.ok(await page.locator('#name-recovery').isVisible());
  }finally{await o.close();}
 });
 test(`${browserName}: speaker name retry lost response is checked without repeating the write`,async()=>{
  const f=await fixture();withName(f,'Bedroom');const o=await open(f,browserName),{page}=o;
  try{
   await nameConflict(f,page);f.state.nameDrop=true;f.state.nameFailRead=true;
   // Initial recovery readback must succeed; fail only the read after the POST.
   await page.route('**/api/speaker-name',async route=>{
    if(route.request().method()==='GET'&&f.state.posts.length===0)await route.fulfill({json:f.state.device.speaker_name});else await route.continue();
   });
   await page.locator('#name-recovery button',{hasText:'Retry with my edits'}).click();
   await page.waitForFunction(()=>document.querySelector('#name-feedback').textContent.includes('before another write'));
   f.state.nameFailRead=false;await page.locator('#name-recovery button',{hasText:'Check saved state'}).click();await requestsFinished(page);
   await page.waitForFunction(()=>document.querySelector('#speaker-heading').textContent==='Guest room');
   assert.equal(f.state.posts.length,1);assert.ok(await page.locator('#save-speaker-name').isDisabled());
   assert.ok(await page.locator('#name-recovery').isHidden());
  }finally{await o.close();}
 });
 test(`${browserName}: speaker name lost response reads back before any retry`,async()=>{
  const f=await fixture();withName(f);f.state.nameDrop=true;f.state.nameFailRead=true;const o=await open(f,browserName),{page}=o;
  try{
   await settings(page);await page.locator('#speaker-name').fill('Bedroom');await page.locator('#save-speaker-name').click();
   await page.waitForFunction(()=>document.querySelector('#name-feedback').textContent.includes('before another write'));
   await page.locator('#speaker-name').fill('Guest room');assert.ok(await page.locator('#save-speaker-name').isDisabled());
   assert.equal(f.state.posts.filter(p=>p.url==='/api/speaker-name').length,1);
   f.state.nameFailRead=false;await page.locator('#name-recovery button').click();
   await page.waitForFunction(()=>document.querySelector('#name-feedback').textContent.includes('choose which values'));
   assert.equal(f.state.posts.filter(p=>p.url==='/api/speaker-name').length,1);
   await page.locator('#name-recovery button',{hasText:'Use saved values'}).click();await saved(page,'name');
   assert.equal(await page.locator('#speaker-name').inputValue(),'Bedroom');assert.equal(f.state.posts.filter(p=>p.url==='/api/speaker-name').length,1);
  }finally{await o.close();}
 });
 test(`${browserName}: speaker name edit during a save needs another Save name`,async()=>{
  const f=await fixture();withName(f);const o=await open(f,browserName),{page}=o,gate=deferred(),started=deferred();
  try{
   await page.route('**/api/speaker-name',async route=>{if(route.request().method()!=='POST'){await route.continue();return;}started.resolve();await gate.promise;await route.continue();});
   await settings(page);await page.locator('#speaker-name').fill('Bedroom');await page.locator('#save-speaker-name').click();await started.promise;
   await page.locator('#speaker-name').fill('Guest room');gate.resolve();
   await page.waitForFunction(()=>document.querySelector('#speaker-heading').textContent==='Bedroom');assert.equal(await page.locator('#speaker-name').inputValue(),'Guest room');
   assert.equal(f.state.posts.filter(p=>p.url==='/api/speaker-name').length,1);
   await page.locator('#save-speaker-name').click();await saved(page,'name');assert.equal(f.state.device.speaker_name.name,'Guest room');
  }finally{gate.resolve();await o.close();}
 });
 test(`${browserName}: speaker name draft warns before leaving and fits narrow screens`,async()=>{
  const f=await fixture();withName(f,'A'.repeat(32));const o=await open(f,browserName),{page}=o;
  try{
   await settings(page);await page.locator('#speaker-name').fill('Guest room');
   let dismissed=false;page.once('dialog',async d=>{dismissed=d.type()==='beforeunload';await d.dismiss();});await page.goto('about:blank',{timeout:3000}).catch(()=>{});assert.ok(dismissed);
   for(const width of [320,390,1280]){await page.setViewportSize({width,height:900});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    if(process.env.OPENATHAN_NAME_SCREENSHOTS && browserName==='chromium')await page.screenshot({path:process.env.OPENATHAN_NAME_SCREENSHOTS+'/name-'+width+'.png',fullPage:true});}
  }finally{await o.close();}
 });
 test(`${browserName}: speaker name missing on older firmware keeps existing UI`,async()=>{
  const f=await fixture(),o=await open(f,browserName),{page}=o;
  try{await settings(page);assert.ok(await page.locator('#speaker-name-group').isHidden());assert.equal(await page.locator('#speaker-heading').textContent(),'OpenAthan');}
  finally{await o.close();}
 });

 test(`${browserName}: Quran loads once on entry and reveals the next selection`,async()=>{
  const f=await fixture();f.state.device.quran={supported:true,playback_token:'boot:0',state:'idle'};
  const o=await open(f,browserName),{page}=o,gate=deferred();let requests=0;
  try{
   await page.route('**/api/quran/catalog',async route=>{
    const editions=route.request().postDataJSON().kind==='editions';
    if(!editions){requests++;await gate.promise;}
    await route.fulfill({json:{state:'ready',request:1,data:editions?{editions:[{id:9,name:'Edition',surahs:[18]}]}:quranReciters()}});
   });
   await page.locator('[data-view=quran]').click();
   await page.waitForFunction(()=>document.getElementById('quran-catalog-feedback').textContent.includes('Loading reciters'));
   assert.ok(await page.locator('#quran-selector-fields').isHidden());
   await page.locator('[data-view=today]').click();await page.locator('[data-view=quran]').click();
   gate.resolve();await page.locator('#quran-reciter').waitFor({state:'visible'});
   assert.equal(requests,1);assert.ok(await page.locator('#quran-surah-fields').isHidden());
   assert.ok(await page.locator('#quran-more').isHidden());
   assert.doesNotMatch(await page.locator('#quran-catalog-feedback').textContent(),/Load more/);
   await page.locator('#quran-reciter').selectOption('1');
   await page.locator('#quran-surah-fields').waitFor({state:'visible'});
   assert.ok(await page.locator('#quran-play').isDisabled());
   await page.locator('#quran-surah').selectOption('18');assert.ok(await page.locator('#quran-play').isEnabled());
   assert.ok(await page.locator('#quran-catalog-feedback').isHidden());
   await page.locator('[data-view=today]').click();await page.locator('[data-view=quran]').click();assert.equal(requests,1);
  }finally{gate.resolve();await o.close();}
 });
 for(const source of ['athan','dua'])test(`${browserName}: Quran defers its first catalog during ${source} and keeps Stop reachable`,async()=>{
  const f=await fixture();f.state.device.quran={supported:true,playback_token:'boot:0',state:'idle'};
  f.state.device.playback_source=source;f.state.device.playback_busy=true;
  if(source==='dua')f.state.device.dua={schema:1,revision:1,enabled:true,ready:true,supported:true,application:'applied',state:'ready',phase:'waiting'};
  const o=await open(f,browserName),{page}=o;let requests=0;
  try{
   await page.route('**/api/quran/catalog',route=>{requests++;return route.fulfill({json:{state:'ready',request:1,data:quranReciters()}});});
   await page.locator('[data-view=quran]').click();
   assert.equal(await page.locator('#quran-playing-title').textContent(),'Athan');
   assert.match(await page.locator('#quran-catalog-feedback').textContent(),/after the announcement/);
   assert.equal(requests,0);assert.ok(await page.locator('#quran-stop').isVisible());
   await page.locator('#quran-stop').click();await page.locator('#quran-reciter').waitFor({state:'visible'});
   assert.equal(requests,1);assert.ok(await page.locator('#quran-stop').isHidden());
  }finally{await o.close();}
 });
 test(`${browserName}: Quran keeps the playing recording and Stop separate from a new selection`,async()=>{
  const f=await fixture();f.state.device.quran={supported:true,playback_token:'boot:0',state:'idle'};
  const o=await open(f,browserName,{viewport:{width:320,height:640}}),{page}=o;
  try{
   await page.route('**/api/quran/catalog',route=>route.fulfill({json:{state:'ready',request:1,data:route.request().postDataJSON().kind==='editions'
    ?{editions:[{id:9,name:'Edition',surahs:[1,18]}]}:{...quranReciters(),surahs:[{id:1,name:'Al-Fatihah'},{id:18,name:'Al-Kahf'}]}}}));
   await page.route('**/api/quran/play',route=>{
    const payload=route.request().postDataJSON();assert.ok(admitQuran(f.state.device,payload));
    f.state.device.quran.state='playing';f.state.device.playing=true;f.state.device.playback_source='quran';
    return route.fulfill({json:structuredClone(f.state.device)});
   });
   await quranControls(page);await page.locator('#quran-play').click();
   await page.waitForFunction(()=>document.getElementById('quran-feedback').textContent.includes('Playing Al-Kahf'));
   assert.equal(await page.locator('#quran-playing-title').textContent(),'Al-Kahf');
   assert.equal(await page.locator('#quran-playing-reciter').textContent(),'Alpha');
   await page.locator('#quran-surah').selectOption('1');
   assert.equal(await page.locator('#quran-playing-title').textContent(),'Al-Kahf');
   assert.equal(await page.locator('#quran-play').textContent(),'Play selected surah');
   assert.ok(await page.locator('#quran-replacement').isVisible());
   assert.ok(await page.locator('#quran-catalog-feedback').isHidden());
   const controls=await page.locator('#quran-stop').boundingBox();
   const nav=await page.locator('.navigation').boundingBox();
   assert.ok(controls.y>=0&&controls.y+controls.height<=nav.y);
   assert.ok(await page.locator('#quran-stop').evaluate(el=>{const r=el.getBoundingClientRect();return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));}));
   await page.locator('#quran-stop').click();await page.waitForFunction(()=>document.getElementById('quran-feedback').textContent==='Playback stopped');
  }finally{await o.close();}
 });
 test(`${browserName}: Quran controls support narrow and enlarged text with long reciter names`,async()=>{
  const f=await fixture();f.state.device.quran={supported:true,playback_token:'boot:0',state:'playing',reciter:1,edition:9,surah:18};
  f.state.device.playing=true;f.state.device.playback_source='quran';
  const o=await open(f,browserName),{page}=o;
  try{
   const name='Long reciter name '.repeat(14);
   await page.route('**/api/quran/catalog',route=>route.fulfill({json:{state:'ready',request:1,data:route.request().postDataJSON().kind==='editions'
    ?{editions:[{id:9,name:'Edition',surahs:[18]}]}:quranReciters(1,name)}}));
   await quranControls(page);
   assert.equal(await page.locator('#quran-playing-reciter').textContent(),name);
   for(const width of [320,390,1280])for(const scale of [1,2]){
    await page.locator('#quran-stop').focus();
    await page.setViewportSize({width,height:950});await page.evaluate(scale=>document.documentElement.style.fontSize=16*scale+'px',scale);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,`${width}px ${scale}x overflow`);
    const small=await page.locator('#quran-view button:visible,#quran-view input:visible,#quran-view select:visible').evaluateAll(els=>els.filter(el=>{const r=el.getBoundingClientRect();return r.height<44||r.width<44;}).map(el=>el.id));
    assert.deepEqual(small,[]);
    await page.locator('#quran-surah').focus();
    await page.waitForFunction(()=>{const el=document.getElementById('quran-surah'),r=el.getBoundingClientRect();return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));});
    const visible=await page.locator('#quran-surah').evaluate(el=>{const r=el.getBoundingClientRect(),cover=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2),player=document.getElementById('quran-player');return {uncovered:el.contains(cover),field:{top:r.top,bottom:r.bottom},cover:cover?.id||cover?.className,player:{top:player.getBoundingClientRect().top,height:player.offsetHeight,position:getComputedStyle(player).position},scroll:scrollY,active:document.activeElement.id};});
    assert.ok(visible.uncovered,`${width}px ${scale}x focused Surah remains uncovered: ${JSON.stringify(visible)}`);
   }
   await page.locator('#quran-stop').focus();await page.keyboard.press(browserName==='webkit'&&process.platform==='darwin'?'Alt+Tab':'Tab');
   assert.equal(await page.evaluate(()=>document.activeElement.id),'quran-volume');
  }finally{await o.close();}
 });
 test(`${browserName}: Quran volume shares saving and cancels an older timer across views`,async()=>{
  const f=await fixture();f.state.device.quran={supported:true,playback_token:'boot:0',state:'idle'};
  const o=await open(f,browserName),{page}=o;
  try{
   await mockQuranCatalog(page);await page.locator('[data-view=quran]').click();
   await slide(page,'quran-volume',35);await saved(page,'quran-volume');
   for(const id of ['volume','settings-volume','quran-volume'])assert.equal(await page.locator('#'+id).inputValue(),'35');
   assert.equal(f.state.mutations,1);
   await page.clock.install();await page.locator('#quran-volume').focus();await page.keyboard.press('ArrowRight');
   await page.locator('[data-view=today]').click();await slide(page,'volume',60);
   await page.clock.runFor(500);await saved(page,'volume');
   assert.equal(f.state.device.settings.volume,60);assert.equal(f.state.mutations,2);
   await page.locator('[data-view=quran]').click();
   assert.equal(await page.locator('#quran-volume-value').textContent(),'60%');
  }finally{await o.close();}
 });
 test(`${browserName}: Quran volume keeps edits and exposes shared recovery after a conflict`,async()=>{
  const f=await fixture();f.state.device.quran={supported:true,playback_token:'boot:0',state:'idle'};
  const o=await open(f,browserName),{page}=o;
  try{
   await mockQuranCatalog(page);await page.locator('[data-view=quran]').click();
   f.state.device.settings.volume=80;f.state.device.revision++;
   await slide(page,'quran-volume',25);
   await page.waitForFunction(()=>document.getElementById('quran-volume-recovery').textContent.includes('Use saved values'));
   assert.equal(await page.locator('#quran-volume').inputValue(),'25');
   await page.locator('#quran-volume-recovery').getByRole('button',{name:'Use saved values'}).click();
   await page.waitForFunction(()=>document.getElementById('quran-volume-recovery').hidden);
   assert.equal(await page.locator('#quran-volume').inputValue(),'80');assert.equal(f.state.mutations,0);
  }finally{await o.close();}
 });
 for(const stopView of ['quran','settings','today'])test(`${browserName}: ${stopView} Stop invalidates a Quran Play not yet delivered`,async()=>{
  const f=await fixture();f.state.device.quran={supported:true,playback_token:'boot:0',state:stopView==='quran'?'playing':'idle'};
  f.state.device.playing=stopView==='quran';f.state.device.playback_source=f.state.device.playing?'quran':'none';
  const o=await open(f,browserName,{},true),{page}=o,gate=deferred(),started=deferred();let attempts=0,admitted=0,stops=0;
  try{
   await mockQuranCatalog(page);
   await page.route('**/api/quran/play',async route=>{attempts++;started.resolve();await gate.promise;
    if(admitQuran(f.state.device,route.request().postDataJSON())){admitted++;await route.fulfill({json:structuredClone(f.state.device)});}
    else await route.fulfill({status:409,json:{error:'Playback changed; check status'}});
   });
   await page.route('**/api/stop',route=>{stops++;stopQuran(f.state.device);return route.fulfill({json:structuredClone(f.state.device)});});
   await quranControls(page);await page.locator('#quran-play').click();await requestStarted(started);
   if(stopView!=='quran')await page.locator(`[data-view=${stopView}]`).click();
   const id=stopView==='quran'?'quran-stop':stopView==='settings'?'settings-stop':'stop';
   assert.ok(await page.locator('#'+id).isVisible());await page.locator('#'+id).click();
   const feedback=stopView==='quran'?'quran-feedback':stopView==='settings'?'settings-playback-feedback':'action-feedback';
   await page.waitForFunction(id=>document.getElementById(id).textContent==='Playback stopped',feedback);
   gate.resolve();await requestsFinished(page);
   await page.locator('[data-view=quran]').click();
   assert.equal(attempts,1);assert.equal(admitted,0);assert.equal(stops,1);assert.equal(f.state.device.quran.state,'idle');
   assert.equal(await page.locator('#quran-feedback').textContent(),'Playback stopped');assert.ok(await page.locator('#quran-play').isEnabled());
   assert.deepEqual(JSON.parse(await page.evaluate(()=>localStorage.getItem('openathan-quran'))),{reciter:'1',edition:'9',surah:'18'});
  }finally{gate.resolve();await o.close();}
 });
 test(`${browserName}: Quran Play survives an idle five-second poll and a late pre-acknowledgement read`,async()=>{
  const f=await fixture();f.state.device.quran={supported:true,playback_token:'boot:0',state:'idle'};
  const o=await open(f,browserName,{},true),{page}=o,gate=deferred(),started=deferred(),oldRead=deferred(),oldStarted=deferred();let idlePolls=0,delayRead=false;
  try{
   await mockQuranCatalog(page);
   await page.route('**/api/quran/play',async route=>{started.resolve();await gate.promise;assert.ok(admitQuran(f.state.device,route.request().postDataJSON()));await route.fulfill({json:structuredClone(f.state.device)});});
   await page.route('**/api/status',async route=>{const raw=structuredClone(f.state.device);if(raw.quran.state==='idle')idlePolls++;
    if(delayRead){delayRead=false;oldStarted.resolve();await oldRead.promise;}await route.fulfill({json:raw});
   });
   await quranControls(page);await page.locator('#quran-play').click();await requestStarted(started);
   const poll=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/status');await page.clock.runFor(5000);await (await poll).finished();
   assert.equal(idlePolls,1);assert.ok(await page.locator('#quran-stop').isVisible());assert.ok(await page.locator('#quran-play').isDisabled());
   delayRead=true;await page.clock.runFor(5000);await requestStarted(oldStarted);
   gate.resolve();await page.waitForFunction(()=>document.getElementById('quran-feedback').textContent.includes('Starting Quran'));
   oldRead.resolve();await requestsFinished(page);
   assert.equal(f.state.device.quran.state,'loading');assert.ok(await page.locator('#quran-stop').isVisible());assert.ok(await page.locator('#quran-play').isDisabled());
   assert.match(await page.locator('#quran-feedback').textContent(),/Starting Quran/);
  }finally{gate.resolve();oldRead.resolve();await o.close();}
 });
 for(const readFails of [false,true])test(`${browserName}: uncertain Quran Play ${readFails?'reconnects':'reads idle'} without allowing another Play`,async()=>{
  const f=await fixture();f.state.device.quran={supported:true,playback_token:'boot:0',state:'idle'};
  const o=await open(f,browserName,{},true),{page}=o;let plays=0;let original;
  try{
   await mockQuranCatalog(page);
   await page.route('**/api/quran/play',route=>{plays++;original=route.request().postDataJSON();f.state.failRead=readFails;
    return readFails?route.abort('timedout'):route.fulfill({status:200,contentType:'application/json',body:'{'});
   });
   await quranControls(page);await page.locator('#quran-play').click();
   await page.waitForFunction(()=>document.getElementById('quran-feedback').textContent.includes('Play unconfirmed'));
   assert.ok(await page.locator('#quran-stop').isVisible());assert.ok(await page.locator('#quran-play').isDisabled());
   if(readFails){f.state.failRead=false;await refresh(page);await page.locator('[data-view=quran]').click();await page.locator('#quran-stop').waitFor({state:'visible'});}
   assert.ok(await page.locator('#quran-play').isDisabled());
   f.state.actionDrop=true;await page.locator('#quran-stop').click();
   await page.waitForFunction(()=>document.getElementById('quran-feedback').textContent==='Playback stopped · confirmed after readback');
   assert.equal(plays,1);assert.equal(admitQuran(f.state.device,original),false);assert.ok(await page.locator('#quran-play').isEnabled());
  }finally{await o.close();}
 });
 for(const omitted of ['playing','quran'])test(`${browserName}: acknowledged Quran Play keeps controls pending after readback omits ${omitted}`,async()=>{
  const f=await fixture();f.state.device.quran={supported:true,playback_token:'boot:0',state:'idle'};
  const o=await open(f,browserName,{},true),{page}=o;let plays=0;
  try{
   await mockQuranCatalog(page);await quranControls(page);
   await page.route('**/api/quran/play',route=>{plays++;assert.ok(admitQuran(f.state.device,route.request().postDataJSON()));return route.fulfill({json:structuredClone(f.state.device)});});
   await page.route('**/api/status',route=>{const raw=structuredClone(f.state.device);delete raw[omitted];return route.fulfill({json:raw});},{times:1});
   await page.locator('#quran-play').click();await page.waitForFunction(()=>document.getElementById('quran-feedback').textContent.includes('Play unconfirmed'));
   assert.ok(await page.locator('#quran-stop').isVisible());assert.ok(await page.locator('#quran-play').isDisabled());assert.equal(plays,1);
   await refresh(page);await page.locator('[data-view=quran]').click();await page.waitForFunction(()=>document.getElementById('quran-feedback').textContent.includes('Starting Quran'));
   assert.equal(plays,1);assert.equal(f.state.device.quran.state,'loading');await page.locator('#quran-stop').click();
   await page.waitForFunction(()=>document.getElementById('quran-feedback').textContent==='Playback stopped');assert.equal(f.state.device.quran.state,'idle');
  }finally{await o.close();}
 });
 test(`${browserName}: Quran Stop cannot confirm idle while the pending Play token remains valid`,async()=>{
  const f=await fixture();f.state.device.quran={supported:true,playback_token:'boot:0',state:'idle'};
  const o=await open(f,browserName,{},true),{page}=o;let stops=0;
  try{
   await mockQuranCatalog(page);
   await page.route('**/api/quran/play',route=>route.fulfill({status:200,contentType:'application/json',body:'{'}));
   await page.route('**/api/stop',route=>{stops++;return route.fulfill({status:200,contentType:'application/json',body:'{'});});
   await quranControls(page);await page.locator('#quran-play').click();await page.waitForFunction(()=>document.getElementById('quran-feedback').textContent.includes('Play unconfirmed'));
   await page.locator('#quran-stop').click();await page.waitForFunction(()=>document.getElementById('quran-feedback').textContent.includes('Stop unconfirmed'));
   assert.ok(await page.locator('#quran-stop').isVisible());assert.ok(await page.locator('#quran-play').isDisabled());
   await page.clock.runFor(5000);await requestsFinished(page);assert.doesNotMatch(await page.locator('#quran-feedback').textContent(),/Playback stopped/);
   stopQuran(f.state.device);await page.clock.runFor(5000);await requestsFinished(page);
   await page.waitForFunction(()=>document.getElementById('quran-feedback').textContent.includes('Playback stopped'));assert.equal(stops,1);
  }finally{await o.close();}
 });
 test(`${browserName}: obsolete Quran Play acknowledgement does not stop a newly due Athan`,async()=>{
  const f=await fixture();f.state.device.quran={supported:true,playback_token:'boot:0',state:'idle'};
  const o=await open(f,browserName,{},true),{page}=o,gate=deferred(),started=deferred();let stops=0;
  try{
   await mockQuranCatalog(page);
   await page.route('**/api/quran/play',async route=>{assert.ok(admitQuran(f.state.device,route.request().postDataJSON()));const raw=structuredClone(f.state.device);started.resolve();await gate.promise;await route.fulfill({json:raw});});
   await page.route('**/api/stop',route=>{stops++;stopQuran(f.state.device);return route.fulfill({json:structuredClone(f.state.device)});});
   await quranControls(page);await page.locator('#quran-play').click();await requestStarted(started);await page.locator('#quran-stop').click();
   await page.waitForFunction(()=>document.getElementById('quran-feedback').textContent==='Playback stopped');
   stopQuran(f.state.device);f.state.device.playing=true;f.state.device.playback_source='athan';
   gate.resolve();await requestsFinished(page);await page.clock.runFor(5000);await requestsFinished(page);
   await page.waitForFunction(()=>document.getElementById('quran-feedback').textContent.includes('Athan is playing'));
   assert.equal(stops,1);assert.equal(f.state.device.playback_source,'athan');assert.equal(f.state.device.playing,true);assert.ok(await page.locator('#quran-play').isDisabled());
  }finally{gate.resolve();await o.close();}
 });
 test(`${browserName}: Quran clients without a playback token must reload before Play`,async()=>{
  const f=await fixture();f.state.device.quran={supported:true,state:'idle'};const o=await open(f,browserName),{page}=o;
  try{await mockQuranCatalog(page);await quranControls(page);assert.ok(await page.locator('#quran-play').isDisabled());assert.match(await page.locator('#quran-feedback').textContent(),/Reload the page/);assert.equal(f.state.posts.filter(p=>p.url==='/api/quran/play').length,0);}
  finally{await o.close();}
 });

 for(const failEdition of [false,true])test(`${browserName}: Quran search coalesces edits during ${failEdition?'failed':'delayed'} editions and ignores obsolete results`,async()=>{
  const f=await fixture();f.state.device.quran={supported:true,playback_token:'boot:0',state:'idle'};
  const o=await open(f,browserName,{},true),{page}=o,gate=deferred(),started=deferred();const posts=[];
  try{
   await page.route('**/api/quran/catalog',async route=>{
    const p=route.request().postDataJSON();posts.push(p);
    if(p.kind==='editions'){
     started.resolve();await gate.promise;
     await route.fulfill(failEdition?{status:503,json:{error:'Obsolete edition failure'}}
      :{json:{state:'ready',request:2,data:{editions:[{id:9,name:'Obsolete edition',surahs:[18]}]}}});
    }else await route.fulfill({json:{state:'ready',request:posts.length,data:quranReciters(p.query?2:1,p.query||'Alpha')}});
   });
   await page.locator('[data-view=quran]').click();
   await page.waitForFunction(()=>!document.getElementById('quran-reciter').disabled);
   await page.locator('#quran-reciter').selectOption('1');await requestStarted(started);
   await page.clock.pauseAt(new Date(await page.evaluate(()=>Date.now())+1000));
   assert.ok(await page.locator('#quran-search').isEnabled());
   await page.locator('#quran-search').fill('B');await page.clock.runFor(200);
   await page.locator('#quran-search').fill('Beta');await page.clock.runFor(failEdition?500:399);
   assert.equal(posts.length,2);gate.resolve();await requestsFinished(page);
   if(!failEdition){assert.equal(posts.length,2);await page.clock.runFor(1);}
   await page.clock.resume();
   await page.waitForFunction(()=>!document.getElementById('quran-reciter').disabled&&document.querySelector('#quran-reciter option[value="2"]'));
   assert.deepEqual(posts.filter(p=>p.kind==='reciters').map(p=>[p.query,p.offset]),[['',0],['Beta',0]]);
   assert.equal(await page.locator('#quran-edition option[value="9"]').count(),0);
   assert.doesNotMatch(await page.locator('#quran-catalog-feedback').textContent(),/Obsolete/);
   assert.equal(posts.filter(p=>p.kind==='editions').length,1);
  }finally{gate.resolve();await o.close();}
 });
 test(`${browserName}: Quran catalog intent rejects stale responses even after returning to the same query`,async()=>{
  const f=await fixture();f.state.device.quran={supported:true,playback_token:'boot:0',state:'idle'};const o=await open(f,browserName,{},true),{page}=o;
  const oldGate=deferred(),oldStarted=deferred(),latestGate=deferred(),latestStarted=deferred();const posts=[];
  try{
   await page.route('**/api/quran/catalog',async route=>{
    const p=route.request().postDataJSON();posts.push(p);const n=posts.length;
    if(n===2){oldStarted.resolve();await oldGate.promise;}
    if(n===3){latestStarted.resolve();await latestGate.promise;}
    await route.fulfill({json:{state:'ready',request:n,data:quranReciters(n===1?1:n===2?9:2,n===2?'Obsolete result':n===3?'Latest Beta':'Alpha')}});
   });
   await page.locator('[data-view=quran]').click();await requestsFinished(page);
   await page.locator('#quran-search').fill('Beta');await page.clock.runFor(400);await requestStarted(oldStarted);
   await page.locator('#quran-search').fill('Gamma');await page.clock.runFor(400);
   await page.locator('#quran-search').fill('Beta');await page.clock.runFor(400);
   oldGate.resolve();await requestStarted(latestStarted);
   assert.equal(await page.locator('#quran-reciter option[value="9"]').count(),0);
   assert.equal(await page.locator('#quran-reciter option[value="1"]').count(),1);
   latestGate.resolve();await page.waitForFunction(()=>!document.getElementById('quran-reciter').disabled);
   assert.deepEqual(posts.map(p=>[p.query,p.offset]),[['',0],['Beta',0],['Beta',0]]);
   assert.equal(await page.locator('#quran-reciter option[value="2"]').textContent(),'Latest Beta');
  }finally{oldGate.resolve();latestGate.resolve();await o.close();}
 });
 test(`${browserName}: Quran Load more before debounce resets a changed query and replaces the list`,async()=>{
  const f=await fixture();f.state.device.quran={supported:true,playback_token:'boot:0',state:'idle'};const o=await open(f,browserName,{},true),{page}=o;
  const gate=deferred(),started=deferred();const posts=[];
  try{
   await page.clock.pauseAt(await page.evaluate(()=>Date.now()+60_000));
   await page.route('**/api/quran/catalog',async route=>{
    const p=route.request().postDataJSON();posts.push(p);
    if(p.query){started.resolve();await gate.promise;}
    await route.fulfill({json:{state:'ready',request:posts.length,data:p.query?quranReciters(21,'Beta'):quranReciters(1,'Alpha',20,25)}});
   });
   await page.locator('[data-view=quran]').click();await requestsFinished(page);
   await page.locator('#quran-search').fill('Beta');await page.locator('#quran-more').click();await requestStarted(started);
   await page.clock.runFor(500);assert.deepEqual(posts.map(p=>[p.query,p.offset]),[['',0],['Beta',0]]);
   gate.resolve();await page.waitForFunction(()=>!document.getElementById('quran-reciter').disabled);
   assert.equal(await page.locator('#quran-reciter option[value="1"]').count(),0);
   assert.equal(await page.locator('#quran-reciter option[value="21"]').count(),1);
   assert.ok(await page.locator('#quran-more').isHidden());
   await page.clock.runFor(1000);await requestsFinished(page);assert.equal(posts.length,2);
  }finally{gate.resolve();await o.close();}
 });
 test(`${browserName}: Quran failed search retries explicitly from zero and only accepted-query pagination appends`,async()=>{
  const f=await fixture();f.state.device.quran={supported:true,playback_token:'boot:0',state:'idle'};const o=await open(f,browserName,{},true),{page}=o;const posts=[];
  try{
   await page.route('**/api/quran/catalog',async route=>{
    const p=route.request().postDataJSON();posts.push(p);
    if(posts.length===2){await route.fulfill({status:503,json:{error:'Search unavailable'}});return;}
    await route.fulfill({json:{state:'ready',request:posts.length,data:p.query?quranReciters(p.offset?3:2,p.offset?'Beta next':'Beta',p.offset?null:20,25):quranReciters(1,'Alpha',20,25)}});
   });
   await page.locator('[data-view=quran]').click();await requestsFinished(page);
   await page.locator('#quran-search').fill('Beta');await page.clock.runFor(400);
   await page.waitForFunction(()=>document.getElementById('quran-catalog-feedback').textContent.includes('Search unavailable'));
   await page.clock.runFor(2000);await requestsFinished(page);assert.equal(posts.length,2);
   await page.locator('#quran-more').click();await page.waitForFunction(()=>!document.getElementById('quran-reciter').disabled);
   assert.equal(await page.locator('#quran-reciter option[value="1"]').count(),0);
   await page.locator('#quran-more').click();await page.waitForFunction(()=>!document.getElementById('quran-reciter').disabled);
   assert.deepEqual(posts.map(p=>[p.query,p.offset]),[['',0],['Beta',0],['Beta',0],['Beta',20]]);
   assert.equal(await page.locator('#quran-reciter option[value="2"]').count(),1);
   assert.equal(await page.locator('#quran-reciter option[value="3"]').count(),1);
  }finally{await o.close();}
 });
 for(const uncertain of [false,true])test(`${browserName}: Quran search during ${uncertain?'uncertain':'pending'} Play waits for fresh status and Athan without repeating Play`,async()=>{
  const f=await fixture();f.state.device.quran={supported:true,playback_token:'boot:0',state:'idle'};const o=await open(f,browserName,{},true),{page}=o;
  const gate=deferred(),started=deferred();const posts=[];let plays=0;
  try{
   await page.route('**/api/quran/catalog',route=>{
    const p=route.request().postDataJSON();posts.push(p);
    return route.fulfill({json:{state:'ready',request:posts.length,data:p.kind==='editions'?{editions:[{id:9,name:'Edition',surahs:[18]}]}:quranReciters(p.query?2:1,p.query||'Alpha')}});
   });
   await page.route('**/api/quran/play',async route=>{
    plays++;f.state.device.quran={supported:true,playback_token:'boot:1',state:'loading',reciter:1,edition:9,surah:18};started.resolve();await gate.promise;
    await route.fulfill(uncertain?{status:200,contentType:'application/json',body:'{'}:{json:structuredClone(f.state.device)});
   });
   await quranControls(page);await page.locator('#quran-play').click();await requestStarted(started);
   await page.locator('#quran-search').fill('B');await page.clock.runFor(200);
   await page.locator('#quran-search').fill('Beta');await page.clock.runFor(500);assert.equal(posts.length,2);
   gate.resolve();await requestsFinished(page);await page.clock.runFor(2000);await requestsFinished(page);
   assert.equal(posts.length,2);assert.ok(await page.locator('#quran-search').isEnabled());
   f.state.device.quran.state='idle';f.state.device.playback_source='athan';
   await page.clock.runFor(2000);await requestsFinished(page);assert.equal(posts.length,2);
   f.state.device.quran.state='playing';f.state.device.playback_source='quran';f.state.device.playing=true;
   await page.clock.runFor(2000);await requestsFinished(page);
   await page.waitForFunction(()=>!document.getElementById('quran-reciter').disabled);
   assert.deepEqual(posts.filter(p=>p.kind==='reciters').map(p=>[p.query,p.offset]),[['',0],['Beta',0]]);
   assert.equal(plays,1);assert.equal(f.state.mutations,0);
  }finally{gate.resolve();await o.close();}
 });
 test(`${browserName}: Quran catalog, editions, surah selection and transient playback`,async()=>{
  const f=await fixture();f.state.device.quran={supported:true,playback_token:'boot:0',state:'idle',reciter:0,edition:0,surah:0};
  const o=await open(f,browserName),{page}=o;let catalog,requestId=0,plays=0;
  try{
   await page.route('**/api/quran/catalog',async route=>{
    if(route.request().method()==='POST'){
     const p=route.request().postDataJSON();requestId++;
     catalog=p.kind==='reciters'?{reciters:[{id:1,name:'Example reciter'}],surahs:[{id:1,name:'Al-Fatihah'},{id:18,name:'Al-Kahf'}],total:1,next_offset:null}
       :{editions:[{id:9,name:'Example edition',surahs:[18]}]};
     await route.fulfill({json:{state:'loading',request:requestId}});
    }else await route.fulfill({json:{state:'ready',request:requestId,data:catalog}});
   });
   await page.route('**/api/quran/play',async route=>{
    plays++;assert.deepEqual(route.request().postDataJSON(),{reciter:1,edition:9,surah:18,expected_playback_token:'boot:0'});
    f.state.device.quran={supported:true,playback_token:'boot:1',state:'loading',reciter:1,edition:9,surah:18};
    await route.fulfill({json:structuredClone(f.state.device)});
   });
   await page.locator('[data-view=quran]').click();
   await page.waitForFunction(()=>!document.getElementById('quran-reciter').disabled);
   await page.locator('#quran-reciter').selectOption('1');
   await page.waitForFunction(()=>!document.getElementById('quran-surah').disabled);
   assert.equal(await page.locator('#quran-surah option[value="1"]').count(),0);
   await page.locator('#quran-surah').selectOption('18');await page.locator('#quran-play').click();
   await page.waitForFunction(()=>document.getElementById('quran-feedback').textContent.includes('Starting Quran'));
   assert.equal(plays,1);assert.ok(await page.locator('#quran-stop').isVisible());
   f.state.device.quran.state='playing';f.state.device.playing=true;f.state.device.playback_source='quran';
   await page.waitForFunction(()=>document.getElementById('quran-feedback').textContent.includes('Playing Al-Kahf'));
   if(process.env.OPENATHAN_QURAN_CAPTURE_DIR&&browserName==='chromium'){
    const {mkdir}=require('node:fs/promises');await mkdir(process.env.OPENATHAN_QURAN_CAPTURE_DIR,{recursive:true});
    await page.setViewportSize({width:1440,height:1000});await page.screenshot({path:join(process.env.OPENATHAN_QURAN_CAPTURE_DIR,'desktop.png'),fullPage:true});
    await page.setViewportSize({width:390,height:844});await page.screenshot({path:join(process.env.OPENATHAN_QURAN_CAPTURE_DIR,'mobile.png'),fullPage:true});
   }
   await page.locator('#quran-stop').click();await page.locator('#quran-stop').waitFor({state:'hidden'});
   assert.equal(f.state.posts.filter(p=>p.url==='/api/stop').length,1);
   assert.equal(f.state.device.quran.state,'idle');assert.equal(f.state.device.playing,false);
   assert.match(await page.locator('#quran-feedback').textContent(),/Playback stopped/);
   assert.doesNotMatch(await page.locator('#quran-feedback').textContent(),/requested|Checking/);
   assert.equal(f.state.mutations,0);assert.equal(plays,1);
  }finally{await o.close();}
 });
 test(`${browserName}: failed Quran catalog leaves retry available`,async()=>{
  const f=await fixture();f.state.device.quran={supported:true,playback_token:'boot:0',state:'idle'};const o=await open(f,browserName),{page}=o;
  let requests=0;
  try{
   await page.route('**/api/quran/catalog',route=>{requests++;return requests===1?route.fulfill({status:503,json:{error:'MP3Quran unavailable'}}):route.fulfill({json:{state:'ready',request:2,data:quranReciters()}});});
   await page.locator('[data-view=quran]').click();
   await page.waitForFunction(()=>document.getElementById('quran-catalog-feedback').textContent.includes('MP3Quran unavailable'));
   assert.ok(await page.locator('#quran-load').isEnabled());assert.ok(await page.locator('#quran-play').isDisabled());
   await page.locator('[data-view=today]').click();await page.locator('[data-view=quran]').click();assert.equal(requests,1);
   await page.locator('#quran-load').click();await page.locator('#quran-reciter').waitFor({state:'visible'});
   assert.equal(requests,2);assert.equal(await page.locator('#quran-load').textContent(),'Refresh reciters');
  }finally{await o.close();await f.close();}
 });
 test(`${browserName}: Quran catalog failure stays visible during playback and completion clears request feedback`,async()=>{
  const f=await fixture();f.state.device.quran={supported:true,playback_token:'boot:0',state:'playing',surah:18};f.state.device.playing=true;f.state.device.playback_source='quran';
  const o=await open(f,browserName),{page}=o;const gate=deferred();
  try{
   await page.route('**/api/quran/catalog',async route=>{await gate.promise;await route.fulfill({status:503,json:{error:'MP3Quran unavailable'}});});
   await page.locator('[data-view=quran]').click();
   assert.match(await page.locator('#quran-catalog-feedback').textContent(),/Loading reciters/);
   assert.match(await page.locator('#quran-feedback').textContent(),/Playing surah 18/);
   gate.resolve();await page.waitForFunction(()=>document.getElementById('quran-catalog-feedback').textContent.includes('MP3Quran unavailable'));
   assert.match(await page.locator('#quran-feedback').textContent(),/Playing surah 18/);
   f.state.device.quran.state='idle';f.state.device.playing=false;f.state.device.playback_source='none';
   await page.waitForFunction(()=>document.getElementById('quran-feedback').textContent.includes('Playback finished or stopped'));
   assert.ok(await page.locator('#quran-stop').isHidden());
  }finally{gate.resolve();await o.close();await f.close();}
 });
 test(`${browserName}: uncertain Quran Play is read back without repeating and Stop cancels loading`,async()=>{
  const f=await fixture();f.state.device.quran={supported:true,playback_token:'boot:0',state:'idle'};const o=await open(f,browserName),{page}=o;let plays=0;
  try{
   await page.route('**/api/quran/catalog',route=>route.fulfill({json:{state:'ready',request:1,data:route.request().postDataJSON().kind==='reciters'
    ?{reciters:[{id:1,name:'Example'}],surahs:[{id:18,name:'Al-Kahf'}],total:1,next_offset:null}
    :{editions:[{id:9,name:'Edition',surahs:[18]}]}}}));
   await page.route('**/api/quran/play',async route=>{
    plays++;f.state.device.quran={supported:true,playback_token:'boot:1',state:'loading',reciter:1,edition:9,surah:18};
    await route.fulfill({status:200,contentType:'application/json',body:'{'});
   });
   await page.route('**/api/stop',async route=>{stopQuran(f.state.device);await route.fulfill({json:structuredClone(f.state.device)});});
   await page.locator('[data-view=quran]').click();
   await page.waitForFunction(()=>!document.getElementById('quran-reciter').disabled);await page.locator('#quran-reciter').selectOption('1');
   await page.waitForFunction(()=>!document.getElementById('quran-surah').disabled);await page.locator('#quran-surah').selectOption('18');
   await page.locator('#quran-play').click();await requestsFinished(page);
   await page.waitForFunction(()=>document.getElementById('quran-feedback').textContent.includes('Starting Quran'));
   assert.equal(plays,1);assert.ok(await page.locator('#quran-play').isDisabled());
   await settings(page);assert.ok(await page.locator('#settings-stop').isVisible());
   assert.match(await page.locator('#settings-playing').textContent(),/Starting Quran/);
   if(process.env.OPENATHAN_QURAN_CAPTURE_DIR&&browserName==='chromium'){
    await page.setViewportSize({width:1440,height:1000});await page.screenshot({path:join(process.env.OPENATHAN_QURAN_CAPTURE_DIR,'settings-loading-desktop.png'),fullPage:true});
    await page.setViewportSize({width:390,height:844});await page.screenshot({path:join(process.env.OPENATHAN_QURAN_CAPTURE_DIR,'settings-loading-mobile.png'),fullPage:true});
   }
   await page.locator('#settings-stop').click();await page.locator('#settings-playing').waitFor({state:'hidden'});
   await page.locator('[data-view=quran]').click();
   await page.locator('#quran-stop').waitFor({state:'hidden'});
   assert.match(await page.locator('#quran-feedback').textContent(),/Playback stopped/);assert.equal(plays,1);assert.equal(f.state.mutations,0);
  }finally{await o.close();await f.close();}
 });
 for(const stopFirst of [false,true])for(const readback of [false,true])test(`${browserName}: revision-aligned timetable survives ${readback?'Stop readback':'Stop reply'} ${stopFirst?'before':'after'} prayer-save confirmation`,async()=>{
  const f=await fixture();f.state.device.playing=true;const o=await open(f,browserName,{},true),{page}=o;
  const saveGate=deferred(),saveStarted=deferred(),stopGate=deferred(),stopStarted=deferred(),verificationGate=deferred(),verificationStarted=deferred();let saves=0,stops=0,reads=0;
  try{
   await settings(page);await page.locator('#calculation-fields summary').click();await page.locator('#offset-asr').fill('60');await page.locator('#preview').click();await page.waitForFunction(()=>!document.getElementById('confirm').hidden);
   await page.route('**/api/settings',async route=>{
    saves++;const body=route.request().postDataJSON();assert.equal(body.expected_revision,1);assert.equal(body.settings.offsets.asr,60);saveStarted.resolve();await saveGate.promise;
    f.state.device.settings=body.settings;f.state.device.revision++;const asr=f.state.device.schedule.times[3];asr.local='2026-09-25 16:45';asr.utc+=3600;f.state.device.next={...f.state.device.next,local:asr.local,utc:asr.utc};
    await route.fulfill({status:200,json:structuredClone(f.state.device)});
   });
   await page.route('**/api/status',async route=>{
    reads++;
    if(reads===1){
     if(readback){const old=structuredClone(f.state.device);stopStarted.resolve();await stopGate.promise;await route.fulfill({status:200,json:old});}
     else await route.continue();
     return;
    }
    verificationStarted.resolve();await verificationGate.promise;await route.continue();
   });
   await page.route('**/api/stop',async route=>{
    stops++;f.state.device.playing=false;
    if(readback){await route.fulfill({status:200,body:'{'});return;}
    const old=structuredClone(f.state.device);stopStarted.resolve();await stopGate.promise;await route.fulfill({status:200,json:old});
   });
   await page.locator('#confirm').click();await saveStarted.promise;await page.locator('#settings-stop').click();await stopStarted.promise;
   if(stopFirst){stopGate.resolve();await page.locator('#settings-stop').waitFor({state:'hidden'});}
   saveGate.resolve();
   if(stopFirst){
    await verificationStarted.promise;await page.locator('[data-view="today"]').click();
    assert.equal(await page.locator('#next-time').textContent(),'16:45','Accept the saved revision\'s timetable before verification finishes');assert.equal(await page.locator('#times [data-prayer="asr"] dd').textContent(),'16:45');assert.ok(await page.locator('#stop').isHidden());
    await settings(page);verificationGate.resolve();
   }
   await page.waitForFunction(()=>document.getElementById('prayer-feedback').textContent==='Prayer settings saved');
   if(!stopFirst){stopGate.resolve();await page.locator('#settings-stop').waitFor({state:'hidden'});}
   await requestsFinished(page);await page.waitForFunction(()=>document.getElementById('settings-playback-feedback').textContent.includes('Playback stopped'));assert.equal(await page.locator('#offset-asr').inputValue(),'60');assert.ok(await page.locator('#settings-stop').isHidden());assert.match(await page.locator('#settings-playback-feedback').textContent(),/Playback stopped/);
   await page.locator('[data-view="today"]').click();assert.equal(await page.locator('#next-name').textContent(),'Asr');assert.equal(await page.locator('#next-time').textContent(),'16:45');assert.equal(await page.locator('[data-prayer="asr"] dd').first().textContent(),'16:45');assert.equal(await page.locator('[aria-current="time"]').count(),1);assert.equal(await page.locator('[aria-current="time"]').getAttribute('data-prayer'),'asr');assert.equal(await page.locator('#readiness-text').textContent(),'Ready to play');assert.ok(await page.locator('#stop').isHidden());assert.equal(await page.locator('#skip').textContent(),'Skip Asr today');
   assert.equal(f.state.device.revision,2);assert.equal(saves,1);assert.equal(stops,1);assert.equal(reads,1+Number(stopFirst));assert.equal(f.state.posts.length,1); // Only the preview uses the simulated server; routed mutations are counted above.
   await page.locator('#skip').click();await page.waitForFunction(()=>document.getElementById('skip').textContent==='Restore Asr today'&&!document.getElementById('skip').disabled);
   const skipped=f.state.posts.find(p=>p.url==='/api/skip').payload;assert.equal(skipped.expected_revision,2);assert.equal(skipped.occurrence.utc,f.state.device.schedule.times[3].utc);assert.equal(await page.locator('[aria-current="time"]').getAttribute('data-prayer'),'asr');assert.match(await page.locator('#times [data-prayer="asr"] dt').textContent(),/Skipped/);
  }finally{saveGate.resolve();stopGate.resolve();verificationGate.resolve();await o.close();}
 });
 for(const atLoad of [false,true])for(const unavailable of ['timezones','storage'])test(`${browserName}: pending helper from ${atLoad?'page URL':'hash handoff'} survives Skip to content during unavailable ${unavailable}`,async()=>{
  const f=await fixture();f.state.device.setup='incomplete';f.state.device.automatic_ready=false;const persisted=structuredClone(f.state.device),fragment='v=1&latitude=43.123456789&longitude=-79.987654321&source=browser&timezone=America%2FToronto';
  if(unavailable==='timezones')f.state.failTimezones=true;else{f.state.device.revision=0;f.state.device.setup='storage_fault';f.state.device.application='storage_fault';delete f.state.device.settings;}
  if(atLoad)f.url+='/#'+fragment;const o=await open(f,browserName,{},true),{page}=o;
  try{
   if(!atLoad){await page.evaluate(hash=>location.hash=hash,fragment);await page.waitForFunction(()=>location.hash==='');}
   assert.notEqual(await page.locator('#latitude').inputValue(),'43.123456789');assert.equal(f.state.mutations,0);
   await page.locator('.skip-link').focus();await page.keyboard.press('Enter');await page.waitForFunction(()=>location.hash==='#main');assert.equal(await page.evaluate(()=>document.activeElement.id),'main');
   if(unavailable==='timezones')f.state.failTimezones=false;else f.state.device=persisted;
   if(await page.locator('#settings-view').isHidden())await settings(page);await page.locator('#refresh').click();await requestsFinished(page);
   await page.waitForFunction(()=>document.getElementById('latitude').value==='43.123456789');
   assert.equal(await page.locator('#latitude').inputValue(),'43.123456789','The pending helper must survive unrelated fragment navigation');assert.equal(await page.locator('#longitude').inputValue(),'-79.987654321');assert.equal(await page.locator('#timezone').inputValue(),'America/Toronto');assert.match(await page.locator('#location-feedback').textContent(),/Browser location suggested/);
   assert.ok(await page.locator('#confirm').isHidden());assert.equal(f.state.mutations,0);assert.equal(f.state.posts.length,0);assert.equal(f.state.device.settings.latitude,0);
  }finally{await o.close();}
 });
 for(const malformed of [false,true])test(`${browserName}: latest recognized location fragment ${malformed?'reports its error instead of applying an older suggestion':'replaces an older pending suggestion'}`,async()=>{
  const f=await fixture();f.state.device.setup='incomplete';f.state.device.automatic_ready=false;f.state.failTimezones=true;const o=await open(f,browserName,{},true),{page}=o;
  try{
   await page.evaluate(()=>location.hash='v=1&latitude=43.65&longitude=-79.38&source=browser&timezone=America%2FToronto');await page.waitForFunction(()=>location.hash==='');
   if(malformed)await page.locator('#latitude').fill('45.5');
   await page.evaluate(bad=>location.hash=bad?'v=1&latitude=invalid&longitude=-79.2&source=ip':'v=1&latitude=44.4&longitude=-79.2&source=ip&timezone=UTC&accuracy=40',malformed);await page.waitForFunction(()=>location.hash==='');
   f.state.failTimezones=false;await page.locator('#refresh').click();await requestsFinished(page);
   await page.waitForFunction(bad=>bad?document.getElementById('prayer-feedback').textContent.includes('Location link was invalid'):document.getElementById('latitude').value==='44.4',malformed);
   assert.equal(await page.locator('#latitude').inputValue(),malformed?'45.5':'44.4');
   if(malformed){assert.match(await page.locator('#prayer-feedback').textContent(),/Location link was invalid/);assert.ok(await page.locator('#location-feedback').isHidden());}
   else{assert.equal(await page.locator('#longitude').inputValue(),'-79.2');assert.equal(await page.locator('#timezone').inputValue(),'UTC');assert.match(await page.locator('#location-feedback').textContent(),/Approximate IP location.*40 km/);}
   assert.equal(f.state.mutations,0);assert.equal(f.state.posts.length,0);
  }finally{await o.close();}
 });
 test(`${browserName}: unrelated fragments do not replay an applied helper or replace manual drafts`,async()=>{
  const f=await fixture();f.state.device.setup='incomplete';f.state.device.automatic_ready=false;const o=await open(f,browserName,{},true),{page}=o;let dialogs=0;page.on('dialog',async dialog=>{dialogs++;await dialog.dismiss();});
  try{
   await page.evaluate(()=>location.hash='v=1&latitude=43.65&longitude=-79.38&source=browser&timezone=America%2FToronto');await page.waitForFunction(()=>document.getElementById('latitude').value==='43.65');await page.locator('#latitude').fill('45.5');
   await page.evaluate(()=>location.hash='location-heading');await page.waitForFunction(()=>location.hash==='#location-heading');await page.locator('.skip-link').focus();await page.keyboard.press('Enter');await page.waitForFunction(()=>location.hash==='#main');await page.locator('#refresh').click();await requestsFinished(page);
   assert.equal(await page.locator('#latitude').inputValue(),'45.5');assert.equal(dialogs,0);assert.match(await page.locator('#prayer-feedback').textContent(),/Draft.*preview before saving/);assert.equal(f.state.mutations,0);assert.equal(f.state.posts.length,0);
  }finally{await o.close();}
 });
 for(const restore of [false,true])for(const stopView of ['today','settings'])test(`${browserName}: older reconnect cannot confirm newer lost ${restore?'Restore':'Skip'} after ${stopView} Stop`,async()=>{
  const f=await fixture();f.state.device.playing=true;f.state.device.firmware={version:'v0.2.1',state:'idle',supported:true};
  f.state.device.settings.latitude=43.123456789;f.state.device.settings.longitude=-79.987654321;
  if(!restore)f.state.device.skip={day:f.state.device.next.day,prayer:f.state.device.next.prayer};
  const o=await open(f,browserName,{},true),{page}=o,gate=deferred(),started=deferred(),actionPath=restore?'/api/cancel-skip':'/api/skip';
  try{
   f.state.actionDrop=true;f.state.failRead=true;await page.locator('#skip').click();
   await page.waitForFunction(()=>document.getElementById('action-feedback').textContent.includes('unconfirmed'));await requestsFinished(page);
   await page.route('**/api/status',async route=>{const raw=structuredClone(f.state.device);started.resolve();await gate.promise;await route.fulfill({status:200,json:raw});},{times:1});
   await page.locator('#reconnect').click();await started.promise;f.state.failRead=false;
   // Firmware contact restores Stop without confirming the outstanding action.
   await page.clock.runFor(3000);await page.waitForFunction(()=>document.getElementById('connection-banner').hidden);assert.ok(await page.locator('#skip').isDisabled());
   if(stopView==='settings')await settings(page);
   const stopId=stopView==='settings'?'settings-stop':'stop';assert.ok(await page.locator('#'+stopId).isEnabled());await page.locator('#'+stopId).click();
   await page.waitForFunction(id=>document.getElementById(id).hidden&&!document.getElementById('skip').disabled,stopId);
   if(stopView==='settings')await page.locator('[data-view="today"]').click();
   assert.equal(await page.locator('#skip').textContent(),restore?'Restore Asr today':'Skip Asr today');
   f.state.actionDrop=true;f.state.failRead=true;await page.locator('#skip').click();
   await page.waitForFunction(action=>document.getElementById('action-feedback').textContent.includes(action+' unconfirmed'),restore?'Restore':'Skip');
   assert.ok(await page.locator('#skip').isDisabled());assert.equal(!!f.state.device.skip,!restore);
   gate.resolve();await requestsFinished(page);
   assert.ok(await page.locator('#skip').isDisabled(),'An older reconnect must not confirm the newer lost action');assert.match(await page.locator('#action-feedback').textContent(),/unconfirmed/);
   assert.ok(await page.locator('#connection-banner').isHidden());await settings(page);await page.locator('#latitude').fill('44.123456789');await slide(page,'settings-volume',35);await requestsFinished(page);
   assert.match(await page.locator('#preferences-feedback').textContent(),/Waiting to save/);assert.equal(f.state.mutations,0);
   await page.locator('#time-format').selectOption('12');await saved(page,'format');assert.equal(f.state.device.time_format.hours,12);assert.equal(f.state.mutations,0);
   assert.deepEqual(f.state.posts.filter(p=>['/api/skip','/api/cancel-skip','/api/stop'].includes(p.url)).map(p=>p.url),[restore?'/api/skip':'/api/cancel-skip','/api/stop',actionPath]);
   f.state.failRead=false;await page.locator('#refresh').click();await saved(page,'preferences');await requestsFinished(page);
   assert.equal(f.state.mutations,1);const payload=f.state.posts.find(p=>p.url==='/api/settings').payload;assert.equal(payload.expected_revision,1);assert.equal(payload.settings.volume,35);assert.equal(payload.settings.latitude,43.123456789);assert.equal(payload.settings.longitude,-79.987654321);
   assert.equal(await page.locator('#latitude').inputValue(),'44.123456789');assert.equal(f.state.posts.filter(p=>p.url==='/api/time-format').length,1);assert.equal(f.state.posts.filter(p=>['/api/skip','/api/cancel-skip','/api/stop'].includes(p.url)).length,3);
   await page.locator('[data-view="today"]').click();assert.ok(await page.locator('#skip').isEnabled());assert.equal(await page.locator('#skip').textContent(),restore?'Skip Asr today':'Restore Asr today');
  }finally{gate.resolve();await o.close();}
 });
 for(const restore of [false,true])for(const key of ['display','lights','time_format'])for(const released of key==='time_format'?[true]:[true,false])test(`${browserName}: unconfirmed ${restore?'Restore':'Skip'} permits independent ${key} ${released?'saves':'only after drag release'}`,async()=>{
  const f=await fixture();f.state.device.firmware={version:'v0.2.1',state:'idle',supported:true};
  f.state.device.display={schema:1,supported:true,revision:1,brightness_percent:50,application:'applied'};
  f.state.device.lights={schema:1,supported:true,revision:1,application:'applied',mode:'green',settings:{enabled:true,brightness_percent:20}};
  if(restore)f.state.device.skip={day:f.state.device.next.day,prayer:f.state.device.next.prayer};
  const o=await open(f,browserName,{},true),{page}=o,group={display:'screen',lights:'lights',time_format:'format'}[key],id=key==='display'?'screen-brightness':'lights-brightness',path='/api/'+key.replace('_','-'),actionPath=restore?'/api/cancel-skip':'/api/skip';
  const value=()=>key==='time_format'?f.state.device.time_format.hours:key==='display'?f.state.device.display.brightness_percent:f.state.device.lights.settings.brightness_percent;
  try{
   await loseSkipResponseAndRestoreContact(f,page);await settings(page);
   if(key==='time_format')await page.locator('#time-format').selectOption('12');else if(released)await slide(page,id,35);else await page.locator('#'+id).evaluate(el=>{el.value='35';el.dispatchEvent(new Event('input',{bubbles:true}));});
   await requestsFinished(page);
   if(!released){assert.equal(value(),key==='display'?50:20);assert.equal(f.state.posts.filter(p=>p.url===path).length,0);assert.match(await page.locator('#'+group+'-feedback').textContent(),/unsaved.*release/i);await page.locator('#'+id).evaluate(el=>el.dispatchEvent(new Event('change',{bubbles:true})));await requestsFinished(page);}
   await saved(page,group);assert.equal(value(),key==='time_format'?12:35);assert.equal(await page.locator('#'+group+'-feedback').textContent(),'Saved to speaker');assert.equal(f.state.posts.filter(p=>p.url===path).length,1);
   await page.clock.runFor(10000);await requestsFinished(page);assert.equal(f.state.posts.filter(p=>p.url===path).length,1);assert.match(await page.locator('#action-feedback').textContent(),/unconfirmed/);assert.ok(await page.locator('#skip').isDisabled());
   assert.equal(f.state.posts.filter(p=>p.url===actionPath).length,1);assert.equal(f.state.mutations,0);
   await page.unroute('**/api/status');await page.clock.runFor(5000);await requestsFinished(page);await page.locator('[data-view="today"]').click();
   await page.waitForFunction(()=>!document.getElementById('skip').disabled);
   assert.ok(await page.locator('#skip').isEnabled());assert.equal(await page.locator('#skip').textContent(),restore?'Skip Asr today':'Restore Asr today');assert.equal(f.state.posts.filter(p=>p.url===actionPath).length,1);assert.equal(f.state.posts.filter(p=>p.url===path).length,1);
  }finally{await o.close();}
 });
 for(const restore of [false,true])for(const reviewed of [false,true])test(`${browserName}: unconfirmed ${restore?'Restore':'Skip'} retains ${reviewed?'reviewed prayer changes':'automatic prayer preferences'} until status readback`,async()=>{
  const f=await fixture();f.state.device.firmware={version:'v0.2.1',state:'idle',supported:true};
  f.state.device.settings.latitude=43.123456789;f.state.device.settings.longitude=-79.987654321;
  if(restore)f.state.device.skip={day:f.state.device.next.day,prayer:f.state.device.next.prayer};
  const o=await open(f,browserName,{},true),{page}=o,actionPath=restore?'/api/cancel-skip':'/api/skip';
  try{
   await loseSkipResponseAndRestoreContact(f,page);await settings(page);await page.locator('#latitude').fill('44.123456789');
   if(reviewed){await page.locator('#preview').click();await page.waitForFunction(()=>!document.getElementById('confirm').hidden);await page.locator('#confirm').click();}
   else{await slide(page,'settings-volume',35);await page.locator('#enabled-asr').uncheck();}
   await requestsFinished(page);assert.equal(f.state.mutations,0);assert.equal(f.state.posts.filter(p=>['/api/settings','/api/activate'].includes(p.url)).length,0);
   assert.equal(await page.locator('#latitude').inputValue(),'44.123456789');if(!reviewed){assert.equal(await page.locator('#settings-volume').inputValue(),'35');assert.equal(await page.locator('#enabled-asr').isChecked(),false);}
   assert.match(await page.locator('#'+(reviewed?'prayer':'preferences')+'-feedback').textContent(),/Waiting to save/);assert.match(await page.locator('#action-feedback').textContent(),/unconfirmed/);
   await page.clock.runFor(10000);await requestsFinished(page);assert.equal(f.state.mutations,0);assert.equal(f.state.posts.filter(p=>p.url===actionPath).length,1);
   await page.unroute('**/api/status');await page.clock.runFor(5000);await requestsFinished(page);
   if(reviewed)await page.waitForFunction(()=>document.getElementById('prayer-feedback').textContent==='Prayer settings saved');else await saved(page,'preferences');
   assert.equal(f.state.mutations,1);const body=f.state.posts.find(p=>p.url==='/api/settings').payload;assert.equal(body.expected_revision,1);assert.equal(body.settings.latitude,reviewed?44.123456789:43.123456789);assert.equal(body.settings.longitude,-79.987654321);
   assert.equal(f.state.device.settings.volume,reviewed?70:35);assert.equal(f.state.device.settings.enabled.asr,reviewed);assert.equal(await page.locator('#latitude').inputValue(),'44.123456789');assert.equal(f.state.posts.filter(p=>p.url===actionPath).length,1);
  }finally{await o.close();}
 });
 for(const key of ['settings','display','lights'])test(`${browserName}: Use saved values discards a captured native ${key} drag before its release`,async()=>{
  const f=await fixture();f.state.device.display={schema:1,supported:true,revision:1,brightness_percent:50,application:'applied'};f.state.device.lights={schema:1,supported:true,revision:1,application:'applied',settings:{enabled:true,brightness_percent:20}};
  const o=await open(f,browserName),{page}=o,group={settings:'preferences',display:'screen',lights:'lights'}[key],id={settings:'settings-volume',display:'screen-brightness',lights:'lights-brightness'}[key],path=key==='settings'?'settings':key;
  const store=()=>key==='settings'?f.state.device:f.state.device[key],value=()=>key==='settings'?store().settings.volume:key==='lights'?store().settings.brightness_percent:store().brightness_percent;
  try{
   await page.clock.install();await settings(page);store().revision++;if(key==='settings')store().settings.volume=80;else if(key==='lights')store().settings.brightness_percent=80;else store().brightness_percent=80;
   await slide(page,id,25);await page.waitForFunction(group=>document.getElementById(group+'-recovery').textContent.includes('Use saved values'),group);await requestsFinished(page);
   const range=page.locator('#'+id);await range.scrollIntoViewIfNeeded();await range.focus();const box=await range.boundingBox(),fraction=await range.evaluate(el=>(+el.value-+el.min)/(+el.max-+el.min));await page.mouse.move(box.x+10+(box.width-20)*fraction,box.y+box.height/2);await page.mouse.down();await page.mouse.move(box.x+10+(box.width-20)*.35,box.y+box.height/2);
   assert.ok(+await range.inputValue()>=30&&+await range.inputValue()<=40);await page.locator('#'+group+'-recovery button').last().focus();await page.keyboard.press('Enter');await requestsFinished(page);
   assert.ok(await page.locator('#'+group+'-recovery').isHidden());assert.equal(await range.inputValue(),'80');await page.mouse.up();await page.clock.runFor(400);await requestsFinished(page);
   assert.equal(value(),80);assert.equal(await range.inputValue(),'80');assert.equal(await page.locator('#'+group+'-feedback').textContent(),'Saved to speaker');assert.equal(f.state.posts.filter(p=>p.url==='/api/'+path).length,1);
  }finally{await page.mouse.up();await o.close();}
 });
 for(const key of ['display','lights']){
  const available=()=>key==='display'?{schema:1,supported:true,revision:3,brightness_percent:50,application:'applied'}:{schema:1,supported:true,revision:3,application:'applied',mode:'green',settings:{enabled:true,brightness_percent:20}};
  // These are the production local API's shapes after a firmware variant no
  // longer initializes the optional preference store.
  const unsupported=()=>key==='display'?{schema:1,supported:false,revision:0,brightness_percent:50,application:'unsupported'}:{schema:1,supported:false,revision:0,application:'unsupported',mode:'off'};
  const controls=key==='display'?'screen-controls':'light-controls',id=key==='display'?'screen-brightness':'lights-brightness';
  test(`${browserName}: newer unsupported ${key} hides controls despite an older supported reply`,async()=>{
   const f=await fixture();f.state.device[key]=available();f.state.device.playing=true;const o=await open(f,browserName),{page}=o,gate=deferred(),started=deferred();
   try{
    await page.clock.install();await settings(page);assert.ok(await page.locator('#'+controls).isVisible());
    await page.route('**/api/status',async route=>{const raw=structuredClone(f.state.device);started.resolve();await gate.promise;await route.fulfill({status:200,json:raw});},{times:1});
    await page.locator('#refresh').click();await started.promise;f.state.device[key]=unsupported();await page.locator('#settings-stop').click();await page.waitForFunction(()=>document.getElementById('settings-playback-feedback').textContent==='Playback stopped');
    assert.ok(await page.locator('#'+controls).isHidden());gate.resolve();await requestsFinished(page);assert.ok(await page.locator('#'+controls).isHidden());assert.ok(await page.locator('#hardware-group').isHidden());
    f.state.device[key]=available();await page.locator('#refresh').click();await requestsFinished(page);assert.ok(await page.locator('#'+controls).isVisible());assert.equal(await page.locator('#'+id).inputValue(),key==='display'?'50':'20');assert.ok(await page.locator('#enabled-asr').isEnabled());
   }finally{gate.resolve();await o.close();}
  });
  test(`${browserName}: unsupported ${key} suspends its queued save while healthy preferences remain usable`,async()=>{
   const f=await fixture();f.state.device[key]=available();f.state.device.playing=true;const o=await open(f,browserName),{page}=o,gate=deferred(),started=deferred(),group=key==='display'?'screen':'lights',value=()=>key==='display'?f.state.device[key].brightness_percent:f.state.device[key].settings.brightness_percent;
   try{
    await page.clock.install();f.state.writeWait=gate.promise;f.state.writeRequested=started.resolve;await slide(page,'volume',25);await started.promise;await settings(page);await slide(page,id,35);
    f.state.device[key]=unsupported();await page.locator('#settings-stop').click();await page.waitForFunction(()=>document.getElementById('settings-playback-feedback').textContent==='Playback stopped');assert.ok(await page.locator('#'+controls).isHidden());
    gate.resolve();await requestsFinished(page);assert.equal(f.state.posts.filter(p=>p.url==='/api/'+key).length,0);await page.locator('#time-format').selectOption('12');await saved(page,'format');assert.equal(f.state.device.time_format.hours,12);
    f.state.device[key]=available();await page.locator('#refresh').click();await saved(page,group);assert.ok(await page.locator('#'+controls).isVisible());assert.equal(value(),35);assert.equal(f.state.posts.filter(p=>p.url==='/api/'+key).length,1);assert.equal(f.state.posts.find(p=>p.url==='/api/'+key).payload.expected_revision,3);
   }finally{gate.resolve();await o.close();}
  });
  test(`${browserName}: initially unsupported ${key} does not supply a confirmed default after a storage fault`,async()=>{
   const f=await fixture();f.state.device[key]=unsupported();const o=await open(f,browserName),{page}=o;
   try{
    await page.clock.install();await settings(page);assert.ok(await page.locator('#'+controls).isHidden());f.state.device[key]=key==='display'?{schema:1,supported:true,revision:0,brightness_percent:50,application:'storage_fault'}:{schema:1,supported:true,revision:0,application:'storage_fault',mode:'off'};
    await page.locator('#refresh').click();await requestsFinished(page);assert.ok(await page.locator('#'+controls).isVisible());assert.ok(await page.locator('#'+id).isDisabled());assert.equal(await page.locator('#'+id+'-value').textContent(),'—');assert.ok(await page.locator('#enabled-asr').isEnabled());
   }finally{await o.close();}
  });
 }

 for(const restore of ['poll','refresh'])for(const key of ['display','lights','time_format'])for(const released of key==='time_format'?[true]:[true,false])test(`${browserName}: restored contact via ${restore} resumes ${key} ${released?'queued saves':'only after drag release'}`,async()=>{
  const f=await fixture();f.state.device.firmware={version:'v0.2.0',state:'current',result:'',error:''};
  f.state.device.display={schema:1,supported:true,revision:1,brightness_percent:50,application:'applied'};
  f.state.device.lights={schema:1,supported:true,revision:1,application:'applied',settings:{enabled:true,brightness_percent:20}};
  const o=await open(f,browserName),{page}=o,gate=deferred(),started=deferred(),group=key==='display'?'screen':key==='lights'?'lights':'format',id=key==='display'?'screen-brightness':'lights-brightness';let volumeWrites=0;
  const value=()=>key==='time_format'?f.state.device.time_format.hours:key==='display'?f.state.device.display.brightness_percent:f.state.device.lights.settings.brightness_percent;
  try{
   await page.clock.install();await page.route('**/api/settings',async route=>{if(route.request().method()!=='POST'){await route.continue();return;}volumeWrites++;started.resolve();await gate.promise;await route.fulfill({status:503,json:{error:'Volume save unavailable'}});});
   await slide(page,'volume',25);await started.promise;await settings(page);
   if(key==='time_format')await page.locator('#time-format').selectOption('12');else if(released)await slide(page,id,35);else await page.locator('#'+id).evaluate(el=>{el.value='35';el.dispatchEvent(new Event('input',{bubbles:true}));});
   f.state.failRead=true;gate.resolve();await page.waitForFunction(()=>document.getElementById('preferences-feedback').textContent.includes('before another write'));await requestsFinished(page);
   assert.ok(await page.locator('#connection-banner').isVisible());assert.equal(value(),key==='time_format'?24:key==='display'?50:20);
   f.state.failRead=false;if(restore==='poll')await page.clock.runFor(5000);else await page.locator('#refresh').click();
   await page.waitForFunction(()=>document.getElementById('connection-banner').hidden);await requestsFinished(page);
   assert.ok(await page.locator('#preferences-recovery').isVisible());assert.match(await page.locator('#preferences-recovery').textContent(),/Check saved state/);assert.equal(await page.locator('#settings-volume').inputValue(),'25');assert.equal(volumeWrites,1);assert.equal(f.state.mutations,0);
   if(!released){assert.equal(value(),key==='display'?50:20);assert.equal(await page.locator('#'+id).inputValue(),'35');assert.match(await page.locator('#'+group+'-feedback').textContent(),/unsaved.*release/i);await page.locator('#'+id).evaluate(el=>el.dispatchEvent(new Event('change',{bubbles:true})));await saved(page,group);}
   assert.equal(value(),key==='time_format'?12:35);assert.equal(await page.locator('#'+group+'-feedback').textContent(),'Saved to speaker');assert.ok(await page.locator('#'+group+'-recovery').isHidden());
   assert.equal(f.state.posts.filter(post=>post.url==='/api/'+key.replace('_','-')).length,1);assert.equal(volumeWrites,1);
  }finally{gate.resolve();await o.close();}
 });
 for(const changed of [false,true])for(const edited of [false,true])test(`${browserName}: remote setup completion ${changed?'with new calculations':'at the same revision'} ${edited?'preserves a local draft':'fills untouched fields'}`,async()=>{
  const f=await fixture();f.state.device.setup='incomplete';f.state.device.automatic_ready=false;
  const o=await open(f,browserName),{page}=o;
  try{
   await page.clock.install();for(const id of ['latitude','longitude','timezone','method'])assert.equal(await page.locator('#'+id).inputValue(),'');
   if(edited){await page.locator('#latitude').fill('44.123456789');await page.locator('#longitude').fill('-79.987654321');await page.locator('#timezone').fill('America/Toronto');await page.locator('#setup-next').click();await page.locator('#method').selectOption('north_america');}
   if(changed){f.state.device.revision++;Object.assign(f.state.device.settings,{latitude:43.123456789,longitude:-80.987654321,timezone:'America/Toronto',method:'egyptian'});}
   f.state.device.setup='active';f.state.device.automatic_ready=true;await page.clock.runFor(5000);await page.waitForFunction(()=>document.getElementById('setup-progress').hidden);await requestsFinished(page);
   assert.ok(await page.locator('.navigation').isVisible());for(const [id,value] of Object.entries(edited?{latitude:'44.123456789',longitude:'-79.987654321',timezone:'America/Toronto',method:'north_america'}:changed?{latitude:'43.123456789',longitude:'-80.987654321',timezone:'America/Toronto',method:'egyptian'}:{latitude:'0',longitude:'0',timezone:'UTC',method:'muslim_world_league'}))assert.equal(await page.locator('#'+id).inputValue(),value);
   assert.ok(await page.locator('#confirm').isHidden());assert.equal(f.state.posts.length,0);
   if(!edited)assert.equal(await page.locator('#prayer-feedback').textContent(),'Saved prayer settings');
   if(edited){assert.ok(await page.locator('#discard').isVisible());await page.locator('[data-view="today"]').click();await settings(page);assert.equal(await page.locator('#latitude').inputValue(),'44.123456789');}
  }finally{await o.close();}
 });
 for(const zone of ['UTC','America/Toronto'])for(const lostReply of [false,true])test(`${browserName}: concurrent ${zone} draft uses confirmed timezone rules after a ${lostReply?'lost':'successful'} save reply`,async()=>{
  const f=await fixture(),toronto={...structuredClone(rules),standard_offset:-18000,daylight_offset:-14400};
  f.state.device.settings.timezone=zone==='UTC'?'America/Toronto':'UTC';f.state.device.settings.timezone_rules=zone==='UTC'?toronto:structuredClone(rules);
  const o=await open(f,browserName),{page}=o;
  try{
   await page.clock.install();await settings(page);await page.locator('#timezone').fill(zone);await page.locator('#latitude').fill('44.123456789');
   f.state.device.settings.timezone=zone;f.state.device.settings.timezone_rules=zone==='UTC'?structuredClone(rules):toronto;f.state.device.revision++;
   await page.locator('#refresh').click();await page.waitForFunction(()=>document.getElementById('prayer-feedback').textContent.includes('preview again'));
   await page.locator('#preview').click();await page.waitForFunction(()=>!document.getElementById('confirm').hidden);f.state.drop=lostReply;
   await page.locator('#confirm').click();await page.waitForFunction(()=>document.getElementById('prayer-feedback').textContent==='Prayer settings saved');
   assert.equal(await page.locator('#prayer-feedback').textContent(),'Prayer settings saved');assert.ok(await page.locator('#prayer-recovery').isHidden());assert.ok(await page.locator('#confirm').isHidden());assert.equal(f.state.mutations,1);assert.equal(f.state.device.revision,3);assert.equal(f.state.device.settings.latitude,44.123456789);
   const body=f.state.posts.find(post=>post.url==='/api/settings').payload;assert.equal(body.expected_revision,2);assert.deepEqual(body.settings.timezone_rules,zone==='UTC'?rules:toronto);assert.equal(body.refresh_timezone,false);
  }finally{await o.close();}
 });
 for(const preference of ['none','released','drag'])test(`${browserName}: Discard after a queued review conflict ${preference==='none'?'restores controls':`preserves ${preference} preference recovery`}`,async()=>{
  const f=await fixture();f.state.device.playing=true;
  const o=await open(f,browserName),{page}=o,gate=deferred(),started=deferred();
  try{
   await page.clock.install();await settings(page);await page.locator('#latitude').fill('44.4');await page.locator('#preview').click();await page.waitForFunction(()=>!document.getElementById('confirm').hidden);
   await page.route('**/api/time-format',async route=>{if(route.request().method()!=='POST'){await route.continue();return;}started.resolve();await gate.promise;await route.continue();});
   await page.locator('#time-format').selectOption('12');await started.promise;
   if(preference==='released')await page.locator('#enabled-asr').uncheck();
   if(preference==='drag')await page.locator('#settings-volume').evaluate(el=>{el.value='35';el.dispatchEvent(new Event('input',{bubbles:true}));});
   await page.locator('#confirm').click();f.state.device.settings.latitude=45.123456789;f.state.device.revision++;
   await page.locator('#settings-stop').click();await page.waitForFunction(()=>!document.getElementById('prayer-recovery').hidden);await page.locator('#discard').click();
   assert.equal(await page.locator('#latitude').inputValue(),'45.123456789');assert.equal(await page.locator('#prayer-feedback').textContent(),'Saved prayer settings restored');assert.ok(await page.locator('#prayer-recovery').isHidden());assert.ok(await page.locator('#confirm').isHidden());
   if(preference==='none'){assert.ok(await page.locator('#preview').isEnabled());assert.ok(await page.locator('#preferences-recovery').isHidden());}
   else{assert.ok(await page.locator('#preview').isDisabled());assert.ok(await page.locator('#preferences-recovery').isVisible());}
   gate.resolve();await saved(page,'format');assert.equal(f.state.mutations,0);
   if(preference!=='none'){
    await page.locator('#preferences-recovery button').first().click();await page.waitForFunction(preference=>document.getElementById('preferences-recovery').hidden&&!document.getElementById('preview').disabled&&(preference==='released'?document.getElementById('preferences-feedback').textContent==='Saved to speaker':/Unsaved.*release/.test(document.getElementById('preferences-feedback').textContent)),preference);assert.ok(await page.locator('#preferences-recovery').isHidden());assert.ok(await page.locator('#preview').isEnabled());
    if(preference==='released'){assert.equal(f.state.device.settings.enabled.asr,false);assert.equal(f.state.mutations,1);}
    else{assert.equal(await page.locator('#settings-volume').inputValue(),'35');assert.equal(f.state.device.settings.volume,70);assert.equal(f.state.mutations,0);await page.locator('#settings-volume').evaluate(el=>el.dispatchEvent(new Event('change',{bubbles:true})));await saved(page,'volume');assert.equal(f.state.device.settings.volume,35);assert.equal(f.state.mutations,1);}
   }
   assert.equal(f.state.device.settings.latitude,45.123456789);await page.locator('[data-view="today"]').click();assert.ok(await page.locator('#skip').isEnabled());await page.locator('#skip').click();await page.waitForFunction(()=>document.getElementById('skip').textContent==='Restore Asr today'&&!document.getElementById('skip').disabled);assert.deepEqual(f.state.device.skip,{day:f.state.device.next.day,prayer:f.state.device.next.prayer});
  }finally{gate.resolve();await o.close();}
 });
 for(const failure of ['http','network'])test(`${browserName}: shared acceptance ignores an older ${failure} refresh failure after newer contact`,async()=>{
  const f=await fixture();f.state.device.playing=true;f.state.stopStillPlaying=true;
  const o=await open(f,browserName),{page}=o,gate=deferred(),started=deferred();
  try{
   await page.clock.install();await page.route('**/api/status',async route=>{started.resolve();await gate.promise;if(failure==='network')await route.abort();else await route.fulfill({status:503,json:{error:'Old status unavailable'}});},{times:1});
   await page.clock.runFor(5000);await started.promise;await page.locator('#stop').click();await page.waitForFunction(()=>document.getElementById('action-feedback').textContent.includes('waiting for playback'));
   gate.resolve();await requestsFinished(page);await page.waitForFunction(()=>document.getElementById('readiness-text').textContent==='Playing'&&!document.getElementById('stop').disabled);assert.ok(await page.locator('#connection-banner').isHidden());assert.ok(await page.locator('#stop').isEnabled());assert.equal(await page.locator('#readiness-text').textContent(),'Playing');
  }finally{gate.resolve();await o.close();}
 });
 test(`${browserName}: versioned review waits for fresh preview when its queued calculation baseline changes`,async()=>{
  const f=await fixture();f.state.device.playing=true;f.state.device.display={schema:1,supported:true,revision:1,brightness_percent:50,application:'applied'};
  const o=await open(f,browserName),{page}=o,gate=deferred(),started=deferred();let settingsWrites=0;
  try{
   await settings(page);await page.route('**/api/display',async route=>{if(route.request().method()!=='POST'){await route.continue();return;}f.state.device.display.brightness_percent=35;f.state.device.display.revision++;const raw=structuredClone(f.state.device.display);started.resolve();await gate.promise;await route.fulfill({status:200,json:raw});});
   page.on('request',request=>{if(request.method()==='POST'&&request.url().endsWith('/api/settings'))settingsWrites++;});
   await slide(page,'screen-brightness',35);await started.promise;await page.locator('#latitude').fill('44.4');await page.locator('#preview').click();await page.waitForFunction(()=>!document.getElementById('confirm').hidden);await page.locator('#confirm').click();
   f.state.device.settings.longitude=77;f.state.device.revision++;await page.locator('#settings-stop').click();await page.waitForFunction(()=>document.getElementById('settings-stop').hidden);gate.resolve();await saved(page,'screen');await page.waitForFunction(()=>document.getElementById('prayer-recovery').textContent.includes('Review prayer draft'));
   assert.equal(settingsWrites,0);assert.ok(await page.locator('#confirm').isHidden());assert.equal(await page.locator('#latitude').inputValue(),'44.4');assert.match(await page.locator('#prayer-recovery').textContent(),/Review prayer draft/);
   await page.locator('#prayer-recovery button').first().click();await page.waitForFunction(()=>document.getElementById('prayer-recovery').hidden&&!document.getElementById('preview').disabled);assert.equal(settingsWrites,0);await page.locator('#preview').click();await page.waitForFunction(()=>!document.getElementById('confirm').hidden);await page.locator('#confirm').click();await page.waitForFunction(()=>document.getElementById('prayer-feedback').textContent==='Prayer settings saved');assert.equal(settingsWrites,1);assert.equal(f.state.device.settings.latitude,44.4);
  }finally{gate.resolve();await o.close();}
 });
 test(`${browserName}: versioned acknowledgment never labels an unfinished newer drag saved`,async()=>{
  const f=await fixture(),gate=deferred(),started=deferred();f.state.writeWait=gate.promise;f.state.writeRequested=started.resolve;
  const o=await open(f,browserName),{page}=o;
  try{
   await slide(page,'volume',35);await started.promise;await page.locator('#volume').evaluate(el=>{el.value='45';el.dispatchEvent(new Event('input',{bubbles:true}));});
   await page.evaluate(()=>{window.savedDuringDrag=0;new MutationObserver(records=>{for(const record of records)if([...record.addedNodes].some(node=>/^Saved/.test(node.textContent)))window.savedDuringDrag++;}).observe(document.getElementById('volume-feedback'),{childList:true});});
   gate.resolve();await requestsFinished(page);await page.waitForFunction(()=>/Unsaved.*release/.test(document.getElementById('volume-feedback').textContent));assert.equal(await page.evaluate(()=>window.savedDuringDrag),0);assert.equal(await page.locator('#volume').inputValue(),'45');assert.match(await page.locator('#volume-feedback').textContent(),/Unsaved.*release/);assert.equal(f.state.device.settings.volume,35);assert.equal(f.state.mutations,1);
   await page.locator('#volume').evaluate(el=>el.dispatchEvent(new Event('change',{bubbles:true})));await saved(page,'volume');assert.equal(f.state.device.settings.volume,45);
  }finally{gate.resolve();await o.close();}
 });
 for(const key of ['display','lights','time_format'])test(`${browserName}: independent ${key} recovery leaves prayer-draft recovery reachable`,async()=>{
  const f=await fixture();f.state.device.display={schema:1,supported:true,revision:1,brightness_percent:50,application:'applied'};
  f.state.device.lights={schema:1,supported:true,revision:1,application:'applied',settings:{enabled:true,brightness_percent:20}};
  const o=await open(f,browserName),{page}=o,group=key==='display'?'screen':key==='lights'?'lights':'format';
  try{
   await settings(page);await page.locator('#latitude').fill('44.4');await page.locator('#preview').click();await page.waitForFunction(()=>!document.getElementById('confirm').hidden);
   f.state.device.revision++;await page.locator('#confirm').click();await page.locator('#prayer-recovery').waitFor({state:'visible'});assert.ok(await page.locator('#prayer-recovery').isVisible());
   f.state.device[key].revision++;if(key==='time_format')await page.locator('#time-format').selectOption('12');else await slide(page,key==='display'?'screen-brightness':'lights-brightness',35);
   await page.locator('#'+group+'-recovery').waitFor({state:'visible'});assert.ok(await page.locator('#'+group+'-recovery').isVisible());
   await page.locator('#'+group+'-recovery button').last().click();await page.locator('#'+group+'-recovery').waitFor({state:'hidden'});assert.ok(await page.locator('#'+group+'-recovery').isHidden());
   assert.ok(await page.locator('#prayer-recovery').isVisible());assert.equal(await page.locator('#latitude').inputValue(),'44.4');
   await page.locator('#prayer-recovery button').first().click();await page.waitForFunction(()=>document.getElementById('prayer-recovery').hidden&&!document.getElementById('preview').disabled);await page.locator('#preview').click();await page.waitForFunction(()=>!document.getElementById('confirm').hidden);await page.locator('#confirm').click();await page.waitForFunction(()=>document.getElementById('prayer-feedback').textContent==='Prayer settings saved');
   assert.equal(f.state.device.settings.latitude,44.4);assert.equal(f.state.mutations,1);assert.ok(await page.locator('#prayer-recovery').isHidden());
  }finally{await o.close();}
 });
 for(const source of ['volume','settings-volume'])for(const inputMode of ['pointer','keyboard']){
  test(`${browserName}: shared volume owner keeps newer ${inputMode} input after switching from ${source}`,async()=>{
   const f=await fixture(),o=await open(f,browserName),{page}=o,target=source==='volume'?'settings-volume':'volume';
   try{
    await page.clock.install();if(source==='settings-volume')await settings(page);
    await page.locator('#'+source).focus();await page.keyboard.press('ArrowRight');
    await page.clock.runFor(100);await page.locator(`[data-view="${target==='volume'?'today':'settings'}"]`).click();
    const range=page.locator('#'+target);
    if(inputMode==='pointer'){
     const box=await range.boundingBox();await page.mouse.move(box.x+10+(box.width-20)*.71,box.y+box.height/2);
     await page.mouse.down();await page.mouse.move(box.x+10+(box.width-20)*.45,box.y+box.height/2);
     assert.equal(await range.inputValue(),'45');await page.clock.runFor(400);
     assert.equal(await range.inputValue(),'45');assert.equal(f.state.mutations,0,'A prior alias timer must not save during this drag');
     await page.mouse.up();await page.clock.runFor(400);
    }else{
     await range.focus();await page.keyboard.press('ArrowLeft');await page.clock.runFor(250);
     assert.equal(f.state.mutations,0,'The superseded timer must be cancelled');await page.clock.runFor(100);
    }
    const expected=inputMode==='pointer'?45:70;
    await page.waitForFunction(({id,value})=>document.getElementById(id).value===String(value)&&document.getElementById(id==='volume'?'volume-feedback':'preferences-feedback').textContent==='Saved to speaker',{id:target,value:expected});
    assert.equal(f.state.device.settings.volume,expected);assert.equal(f.state.mutations,1);
    assert.equal(await page.locator('#'+source).inputValue(),String(expected));
   }finally{await page.mouse.up();await o.close();}
  });
 }
 test(`${browserName}: shared acceptance keeps newer update status after an older firmware poll`,async()=>{
  const f=await fixture();f.state.device.playing=true;f.state.device.firmware={version:'v0.2.0',state:'current',result:'',error:''};
  const o=await open(f,browserName),{page}=o,gate=deferred(),started=deferred();
  try{
   await page.clock.install();await page.route('**/api/firmware',async route=>{const raw=structuredClone(f.state.device.firmware);started.resolve();await gate.promise;await route.fulfill({status:200,json:raw});});
   await page.clock.runFor(3100);await started.promise;
   f.state.device.firmware={version:'v0.2.0',state:'available',available:{version:'v0.3.0'},result:'',error:''};
   await settings(page);await page.locator('#settings-stop').click();await page.waitForFunction(()=>document.getElementById('firmware-status').textContent.includes('available'));
   const response=page.waitForResponse(r=>r.url().endsWith('/api/firmware'));gate.resolve();await (await response).finished();await page.clock.runFor(20);
   assert.match(await page.locator('#firmware-status').textContent(),/available/);assert.ok(await page.locator('#firmware-install').isVisible());
  }finally{gate.resolve();await o.close();}
 });
 for(const failure of [false,true])test(`${browserName}: preview lifecycle ignores a ${failure?'failed':'ready'} setup preview after Back`,async()=>{
  const f=await fixture();f.state.device.setup='incomplete';f.state.device.automatic_ready=false;
  const o=await open(f,browserName),{page}=o,gate=deferred(),started=deferred();
  try{
   await page.clock.install();await page.locator('#latitude').fill('44.4');await page.locator('#longitude').fill('-79.2');await page.locator('#timezone').fill('America/Toronto');await page.locator('#setup-next').click();await page.locator('#method').selectOption('north_america');
   await page.route('**/api/preview',async route=>{started.resolve();await gate.promise;await route.fulfill({status:failure?503:200,json:failure?{error:'Old preview failed'}:f.state.device.schedule});});
   await page.locator('#setup-next').click();await started.promise;await page.locator('#setup-back').click();
   const feedback=await page.locator('#prayer-feedback').textContent(),response=page.waitForResponse(r=>r.url().endsWith('/api/preview'));
   gate.resolve();await (await response).finished();await page.clock.runFor(20);
   assert.ok(await page.locator('#location-fields').isVisible());assert.ok(await page.locator('#confirm').isHidden());assert.ok(await page.locator('#prayer-preview').isHidden());
   assert.equal(await page.locator('#prayer-feedback').textContent(),feedback);assert.equal(await page.locator('#setup-progress [aria-current="step"]').textContent(),'Location');
  }finally{gate.resolve();await o.close();}
 });
 test(`${browserName}: preview lifecycle permits only one pending setup preview`,async()=>{
  const f=await fixture();f.state.device.setup='incomplete';f.state.device.automatic_ready=false;
  const o=await open(f,browserName),{page}=o,gate=deferred(),started=deferred();let previews=0;
  try{
   await page.locator('#latitude').fill('44.4');await page.locator('#longitude').fill('-79.2');await page.locator('#timezone').fill('America/Toronto');await page.locator('#setup-next').click();await page.locator('#method').selectOption('north_america');
   await page.route('**/api/preview',async route=>{previews++;started.resolve();await gate.promise;await route.fulfill({status:200,json:f.state.device.schedule});});
   await page.locator('#setup-next').click();await started.promise;assert.ok(await page.locator('#setup-next').isDisabled());
   await page.locator('#setup-next').evaluate(el=>el.click());assert.equal(previews,1);gate.resolve();await page.waitForFunction(()=>!document.getElementById('confirm').hidden);
   assert.equal(previews,1);
  }finally{gate.resolve();await o.close();}
 });
 test(`${browserName}: development firmware shows its installed version with updates unavailable`,async()=>{
  const f=await fixture();f.state.device.firmware={version:'v0.4.0',hardware:'waveshare-esp32-s3-touch-lcd-1_85c-box-v2',updates_enabled:false,supported:false,state:'idle',result:'',error:''};
  const o=await open(f,browserName),{page}=o;
  try {
   await settings(page);
   assert.equal(await page.locator('#firmware-version').textContent(),'Installed: v0.4.0');
   assert.match(await page.locator('#firmware-status').textContent(),/Updates are unavailable/);
   for(const id of ['firmware-check','firmware-install','firmware-cancel','firmware-notes','firmware-last-check'])assert.ok(await page.locator('#'+id).isHidden());
   await page.locator('#firmware-check').evaluate(el=>el.click());
   assert.equal(f.state.posts.filter(p=>p.url.startsWith('/api/firmware/')).length,0);
  }finally{await o.close();}
 });
 test(`${browserName}: a superseded queue clears its reconnect hint and permits checks`,async()=>{
  const f=await fixture();f.state.device.firmware={version:'v0.4.0',state:'current',result:'superseded',error:''};
  const browser=await ({chromium,webkit}[browserName]).launch({headless:true});
  const page=await browser.newPage({httpCredentials:{username:'admin',password:'browser test password'}});
  await page.addInitScript(()=>sessionStorage.setItem('firmware-expected','v0.3.0'));
  try {
    await page.goto(f.url);await page.locator('[data-view="settings"]').click();await page.waitForFunction(()=>!document.querySelector('#firmware-section').hidden);
    assert.equal(await page.evaluate(()=>sessionStorage.getItem('firmware-expected')),null);
    assert.ok(await page.locator('#firmware-check').isEnabled());
    await page.locator('#firmware-check').click();
    await page.waitForFunction(()=>document.querySelector('#firmware-status').textContent.includes('available'));
    assert.equal(f.state.posts.filter(p=>p.url==='/api/firmware/check').length,1);
  }finally{await browser.close();await f.close();}
 });
 for(const denied of ['access','getItem','setItem','removeItem']) {
  test(`${browserName}: denied storage ${denied} preserves settings and firmware actions`,async()=>{
   const f=await fixture();f.state.device.setup='active';f.state.device.automatic_ready=true;
   f.state.device.settings.latitude=44.4;
   f.state.device.firmware={version:'v0.2.0',state:'available',available:{version:'v0.3.0'},result:'',error:''};
   const browser=await ({chromium,webkit}[browserName]).launch({headless:true});
   const page=await browser.newPage({httpCredentials:{username:'admin',password:'browser test password'}});
   const errors=[];page.on('pageerror',error=>errors.push(error.message));
   await page.addInitScript(operation=>{
    const denied=()=>{throw new DOMException('Browser storage denied','SecurityError');};
    if(operation==='access')Object.defineProperty(window,'sessionStorage',{get:denied});
    else Object.defineProperty(Storage.prototype,operation,{value:denied});
   },denied);
   try {
    await page.goto(f.url);await page.locator('[data-view="settings"]').click();await page.waitForFunction(()=>document.querySelector('#latitude').value==='44.4' && !document.querySelector('#firmware-install').disabled);
    await page.locator('#latitude').fill('45.2');
    await page.locator('#firmware-install').click();
    await page.waitForFunction(()=>!document.querySelector('#firmware-cancel').hidden && !document.querySelector('#firmware-cancel').disabled);
    assert.equal(await page.locator('#latitude').inputValue(),'45.2');
    await page.locator('#firmware-cancel').click();
    await page.waitForFunction(()=>document.querySelector('#firmware-cancel').hidden && !document.querySelector('#firmware-install').disabled);
    await page.locator('#firmware-install').click();
    await page.waitForFunction(()=>!document.querySelector('#firmware-cancel').hidden && !document.querySelector('#firmware-cancel').disabled);
    f.state.device.firmware={version:'v0.3.0',state:'success',result:'success',error:''};
    await page.waitForFunction(()=>document.querySelector('#firmware-status').textContent.includes('updated successfully') && !document.querySelector('#firmware-check').disabled);
    assert.equal(f.state.posts.filter(p=>p.url==='/api/firmware/install').length,2);
    assert.equal(f.state.posts.filter(p=>p.url==='/api/firmware/cancel').length,1);
    await page.locator('#preview').click();await page.locator('#confirm').click();await page.waitForFunction(()=>document.querySelector('#prayer-feedback').textContent==='Prayer settings saved');
    assert.equal(f.state.device.settings.latitude,45.2);assert.deepEqual(errors,[]);
   }finally{await browser.close();await f.close();}
  });
 }
 test(`${browserName}: USB transfer and power handoff block network update controls`,async()=>{
  const f=await fixture();f.state.device.firmware={version:'v0.4.0',state:'usb_receiving',transport:'usb',queued_version:'v0.5.0',received:100,available:{version:'v0.5.0',bytes:300},error:''};
  const o=await open(f,browserName),{page}=o;
  try {
    await settings(page);await page.waitForFunction(()=>document.querySelector('#firmware-status').textContent.includes('over USB'));
    assert.ok(await page.locator('#firmware-check').isDisabled());
    assert.ok(await page.locator('#firmware-cancel').isHidden());
    assert.ok(await page.locator('#firmware-install').isHidden());
    f.state.device.firmware={version:'v0.4.0',state:'usb_selection_uncertain',transport:'usb',queued_version:'v0.5.0',error:''};
    await page.waitForFunction(()=>document.querySelector('#firmware-status').textContent.includes('handoff is uncertain'));
    assert.ok(await page.locator('#firmware-check').isDisabled());
    assert.ok(await page.locator('#firmware-cancel').isHidden());
    assert.ok(await page.locator('#firmware-install').isHidden());
    f.state.device.firmware={version:'v0.4.0',state:'awaiting_power',transport:'usb',queued_version:'v0.5.0',error:''};
    await page.waitForFunction(()=>document.querySelector('#firmware-status').textContent.includes('Pyramid bottom port'));
    assert.ok(await page.locator('#firmware-check').isDisabled());
    assert.ok(await page.locator('#firmware-cancel').isHidden());
    assert.equal(f.state.posts.filter(p=>p.url.startsWith('/api/firmware/')).length,0);
  }finally{await o.close();}
 });
 for(const usbState of ['usb_descriptor','usb_receiving','usb_interrupted','usb_selection_uncertain','awaiting_power'])for(const view of ['today','settings'])test(`${browserName}: ${view} Stop remains available during ${usbState}`,async()=>{
  const f=await fixture();f.state.device.playing=true;
  f.state.device.firmware={version:'v0.4.0',state:usbState,transport:'usb',queued_version:'v0.5.0',received:100,error:''};
  const before=structuredClone(f.state.device),o=await open(f,browserName),{page}=o;
  try{
    if(view==='settings')await settings(page);
    const button=page.locator(view==='settings'?'#settings-stop':'#stop');
    assert.ok(await button.isVisible());assert.ok(await button.isEnabled());
    await button.click();await button.waitFor({state:'hidden'});await requestsFinished(page);
    assert.match(await page.locator(view==='settings'?'#settings-playback-feedback':'#action-feedback').textContent(),/Playback stopped/);
    assert.deepEqual(f.state.posts.map(post=>({url:post.url,payload:post.payload})),[{url:'/api/stop',payload:{}}]);
    assert.deepEqual(f.state.device,{...before,playing:false});
    if(view==='today')await settings(page);
    assert.ok(await page.locator('#settings-stop').isHidden());
    assert.ok(await page.locator('#firmware-check').isDisabled());
    assert.ok(await page.locator('#firmware-cancel').isHidden());
    assert.ok(await page.locator('#firmware-install').isHidden());
    await page.locator('[data-view="today"]').click();assert.ok(await page.locator('#stop').isHidden());
  }finally{await o.close();}
 });
 test(`${browserName}: a queued task-start failure stays visibly cancellable`,async()=>{
  const f=await fixture();f.state.device.firmware={version:'v0.2.0',state:'queued',queued_version:'v0.3.0',error:'Not enough memory to start the update; retrying after five minutes'};
  const browser=await ({chromium,webkit}[browserName]).launch({headless:true});
  const page=await browser.newPage({httpCredentials:{username:'admin',password:'browser test password'}});
  try {
    await page.goto(f.url);await page.locator('[data-view="settings"]').click();await page.waitForFunction(()=>!document.querySelector('#firmware-cancel').hidden);
    assert.match(await page.locator('#firmware-status').textContent(),/retrying after five minutes/);
    assert.ok(await page.locator('#firmware-check').isDisabled());
    assert.ok(await page.locator('#firmware-cancel').isEnabled());
    await page.locator('#firmware-cancel').click();
    await page.waitForFunction(()=>document.querySelector('#firmware-cancel').hidden);
    assert.equal(f.state.device.firmware.queued_version,'');
    assert.equal(f.state.posts.filter(p=>p.url==='/api/firmware/cancel').length,1);
  }finally{await browser.close();await f.close();}
 });
 test(`${browserName}: uncertain install blocks another action until status returns`,async()=>{
  const f=await fixture();f.state.device.firmware={version:'v0.2.0',state:'available',available:{version:'v0.3.0'},result:'',error:''};
  const browser=await ({chromium,webkit}[browserName]).launch({headless:true});
  const page=await browser.newPage({httpCredentials:{username:'admin',password:'browser test password'}});
  try {
    await page.goto(f.url);await page.locator('[data-view="settings"]').click();await page.waitForFunction(()=>!document.querySelector('#firmware-install').hidden);
    f.state.firmwareDrop=true;f.state.failRead=true;
    await page.locator('#firmware-install').click();
    await page.waitForFunction(()=>document.querySelector('#firmware-status').textContent.includes('Waiting to read update status'));
    assert.ok(await page.locator('#firmware-install').isDisabled());
    assert.ok(await page.locator('#firmware-check').isDisabled());
    assert.equal(f.state.posts.filter(p=>p.url==='/api/firmware/install').length,1);
    f.state.failRead=false;
    await page.waitForFunction(()=>!document.querySelector('#firmware-cancel').hidden && !document.querySelector('#firmware-cancel').disabled);
    assert.equal(f.state.posts.filter(p=>p.url==='/api/firmware/install').length,1);
  }finally{await browser.close();await f.close();}
 });
 test(`${browserName}: firmware queue and uncertain response preserve edits`,async()=>{
  const f=await fixture();f.state.device.firmware={version:'v0.2.0',state:'available',received:0,last_check:1700000000,available:{version:'v0.3.0',bytes:1000},result:'',error:''};
  const browser=await ({chromium,webkit}[browserName]).launch({headless:true});
  const page=await browser.newPage({viewport:{width:390,height:844},httpCredentials:{username:'admin',password:'browser test password'}});
  try {
    await page.goto(f.url);await page.locator('[data-view="settings"]').click();await page.waitForFunction(()=>!document.querySelector('#firmware-install').hidden);
    await page.locator('#latitude').fill('44.4');
    f.state.firmwareDrop=true;await page.locator('#firmware-install').click();
    await page.waitForFunction(()=>document.querySelector('#firmware-status').textContent.includes('queued'));
    assert.equal(f.state.posts.filter(p=>p.url==='/api/firmware/install').length,1);
    assert.deepEqual(f.state.posts.find(p=>p.url==='/api/firmware/install').payload,{version:'v0.3.0'});
    assert.equal(await page.locator('#latitude').inputValue(),'44.4');
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    assert.ok(await page.locator('#firmware-check').isDisabled());
    await page.screenshot({path:join(process.env.OPENATHAN_TEST_OUTPUT_DIR || require('node:os').tmpdir(),`openathan-upgrade-mobile-${browserName}.png`),fullPage:true});
    await page.locator('#firmware-cancel').click();
    await page.waitForFunction(()=>document.querySelector('#firmware-status').textContent.includes('No update'));
    assert.equal(f.state.device.firmware.queued_version,'');assert.equal(f.state.mutations,0);
    f.state.device.firmware.supported=false;
    await page.waitForFunction(()=>document.querySelector('#firmware-status').textContent.includes('maintainer USB'));
    assert.ok(await page.locator('#firmware-install').isDisabled());
  }finally{await browser.close();await f.close();}
 });
 test(`${browserName}: firmware reconnect reports rollback and success`,async()=>{
  const f=await fixture();f.state.device.firmware={version:'v0.2.0',state:'queued',queued_version:'v0.3.0',result:'',error:''};
  const browser=await ({chromium,webkit}[browserName]).launch({headless:true});
  const page=await browser.newPage({httpCredentials:{username:'admin',password:'browser test password'}});
  try {
    await page.goto(f.url);await page.locator('[data-view="settings"]').click();await page.waitForFunction(()=>document.querySelector('#firmware-status').textContent.includes('queued'));
    f.state.device.firmware.state='rolled_back';f.state.device.firmware.result='rolled_back';
    await page.waitForFunction(()=>document.querySelector('#firmware-status').textContent.includes('previous firmware'));
    f.state.device.firmware.version='v0.3.0';f.state.device.firmware.state='success';f.state.device.firmware.result='success';
    await page.waitForFunction(()=>document.querySelector('#firmware-status').textContent.includes('updated successfully'));
    await page.screenshot({path:join(process.env.OPENATHAN_TEST_OUTPUT_DIR || require('node:os').tmpdir(),`openathan-upgrade-desktop-${browserName}.png`),fullPage:true});
    assert.equal(f.state.posts.filter(p=>p.url.startsWith('/api/firmware/')).length,0);
  }finally{await browser.close();await f.close();}
 });
 test(`${browserName}: sustained authentication and transparent nonce renewal`,async()=>{
  const f=await fixture();f.state.device.setup='active';
  const browser=await ({chromium,webkit}[browserName]).launch({headless:true}).catch(async(error)=>{await f.close();throw error;});
  const context=await browser.newContext(browserName==='chromium'?{}:{httpCredentials:{username:'admin',password:'browser test password'}});
  const page=await context.newPage();let prompts=0;
  try{
    if(browserName==='chromium'){
      // Model one user sign-in. Reject any later credential prompt so the
      // test cannot hide a broken renewal by silently supplying the password.
      const cdp=await context.newCDPSession(page);
      await cdp.send('Fetch.enable',{handleAuthRequests:true});
      cdp.on('Fetch.requestPaused',e=>cdp.send('Fetch.continueRequest',{requestId:e.requestId}));
      cdp.on('Fetch.authRequired',e=>{
        prompts++;
        cdp.send('Fetch.continueWithAuth',{requestId:e.requestId,authChallengeResponse:prompts===1
          ?{response:'ProvideCredentials',username:'admin',password:'browser test password'}:{response:'CancelAuth'}});
      });
    }
    await page.goto(f.url);await page.waitForFunction(()=>document.querySelector('#volume-value').textContent==='70%');
    const initialChallenges=f.state.challenges.length;
    const responses=await page.evaluate(async()=>{
      const result=[];
      for(let i=0;i<25;i++)result.push(...await Promise.all(Array.from({length:4},()=>fetch('/api/status').then(r=>r.status))));
      return result;
    });
    assert.ok(responses.every(code=>code===200));
    assert.equal(f.state.challenges.length,initialChallenges);
    if(browserName==='chromium'){assert.ok(f.state.cnonces.size>8);assert.equal(prompts,1);}
    // Expire the real verifier's nonce; a challenged POST must renew before it
    // reaches the mutation handler and commit only once.
    f.state.now+=300000;
    const saved=await page.evaluate(async body=>{
      return fetch('/api/settings',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify(body)}).then(r=>r.status);
    },{schema:1,expected_revision:f.state.device.revision,settings:{...f.state.device.settings,volume:35}});
    assert.equal(saved,200);assert.equal(f.state.mutations,1);
    const renewed=f.state.challenges.slice(initialChallenges);
    assert.equal(renewed.length,1);assert.match(renewed[0],/stale=true/);
    if(browserName==='chromium')assert.equal(prompts,1);
    assert.equal(f.state.device.settings.volume,35);
    f.state.now+=300000;
    assert.equal(await page.evaluate(()=>fetch('/api/status').then(r=>r.status)),200);
    assert.equal(f.state.challenges.length,initialChallenges+2);
    assert.match(f.state.challenges.at(-1),/stale=true/);
    if(browserName==='chromium')assert.equal(prompts,1);
  }finally{await context.close();await browser.close();await f.close();}
 });
 test(`${browserName}: upcoming occurrence survives skip/restore and follows authoritative advancement`,async()=>{
  const f=await fixture(),o=await open(f,browserName),{page}=o;
  try{
   assert.equal(await page.locator('#next-name').textContent(),'Asr');assert.equal(await page.locator('[aria-current="time"]').getAttribute('data-prayer'),'asr');
   await page.locator('#skip').click();await page.waitForFunction(()=>document.querySelector('#readiness-text').textContent==='Athan skipped today');
   assert.deepEqual(f.state.device.skip,{day:f.state.device.next.day,prayer:f.state.device.next.prayer});
   assert.equal(await page.locator('#next-name').textContent(),'Asr');assert.equal(await page.locator('[aria-current="time"]').count(),1);assert.match(await page.locator('[aria-current="time"] small').textContent(),/Skipped/);assert.match(await page.locator('#skip').textContent(),/Restore Asr today/);
   await page.locator('#skip').click();await page.waitForFunction(()=>document.querySelector('#readiness-text').textContent==='Ready to play');
   assert.equal(f.state.device.skip,undefined);
   assert.deepEqual(f.state.posts.map(post=>post.url),['/api/skip','/api/cancel-skip']);
   assert.equal(await page.locator('[aria-current="time"]').getAttribute('data-prayer'),'asr');
   f.state.device.next={...f.state.device.next,prayer:3,name:'Maghrib',...f.state.device.schedule.times[4]};await refresh(page);await page.waitForFunction(()=>document.querySelector('#next-name').textContent==='Maghrib');
   assert.equal(await page.locator('[aria-current="time"]').getAttribute('data-prayer'),'maghrib');
   f.state.device.next={day:20722,prayer:0,name:'Fajr',utc:Date.parse('2026-09-26T05:30Z')/1000,local:'2026-09-26 05:30'};await refresh(page);await page.waitForFunction(()=>document.querySelector('#next-name').textContent==='Fajr');
   assert.equal(await page.locator('[aria-current="time"]').count(),0);assert.ok(await page.locator('#next-date').isVisible());
  }finally{await o.close();}
 });
 test(`${browserName}: disconnected status freezes the board and waiting time clears it`,async()=>{
  const f=await fixture(),o=await open(f,browserName),{page}=o;
  try{
   f.state.device.playing=true;await refresh(page);await page.waitForFunction(()=>!document.querySelector('#stop').hidden);
   f.state.failRead=true;await refresh(page);await page.waitForFunction(()=>!document.querySelector('#connection-banner').hidden);
   assert.equal(await page.locator('#next-name').textContent(),'Asr');assert.equal(await page.locator('[aria-current="time"]').count(),1);assert.match(await page.locator('#connection-detail').textContent(),/stale.*unknown/);assert.ok(await page.locator('#stop').isDisabled());
   f.state.failRead=false;f.state.device.clock_ready=false;f.state.device.next=undefined;f.state.device.schedule={state:'waiting_for_time'};await page.locator('#reconnect').click();await page.waitForFunction(()=>document.querySelector('#next-name').textContent==='—');assert.equal(await page.locator('[aria-current="time"]').count(),0);
  }finally{await o.close();}
 });
 test(`${browserName}: preference saves preserve coordinate precision and calculation drafts`,async()=>{
  const f=await fixture();f.state.device.settings.latitude=43.6532123456789;f.state.device.settings.longitude=-79.3832123456789;
  const o=await open(f,browserName),{page}=o;
  try{
   await settings(page);await page.locator('#latitude').fill('44.4');await page.locator('#method').selectOption('north_america');await page.locator('#asr').selectOption('hanafi');await page.locator('#calculation-fields summary').click();await page.locator('#high-latitude').selectOption('middle_of_night');await page.locator('#offset-asr').fill('3');await page.locator('#enabled-asr').uncheck();
   await page.waitForFunction(()=>document.querySelector('#preferences-feedback').textContent==='Saved to speaker');
   assert.equal(f.state.device.settings.latitude,43.6532123456789);assert.equal(f.state.device.settings.longitude,-79.3832123456789);assert.equal(f.state.device.settings.method,'muslim_world_league');assert.equal(f.state.device.settings.asr_method,'standard');assert.equal(f.state.device.settings.high_latitude,'auto');assert.equal(f.state.device.settings.offsets.asr,0);assert.deepEqual(f.state.device.settings.timezone_rules,rules);
   await page.locator('[data-view="today"]').click();await slide(page,'volume',35);await saved(page,'volume');
   await settings(page);assert.equal(await page.locator('#latitude').inputValue(),'44.4');assert.equal(await page.locator('#method').inputValue(),'north_america');
   await page.locator('#preview').click();await page.waitForFunction(()=>!document.querySelector('#confirm').hidden);assert.equal(f.state.mutations,2);
   await page.locator('#confirm').click();await page.waitForFunction(()=>document.querySelector('#prayer-feedback').textContent==='Prayer settings saved');assert.equal(f.state.device.settings.latitude,44.4);assert.equal(f.state.device.settings.asr_method,'hanafi');assert.equal(f.state.device.settings.high_latitude,'middle_of_night');assert.equal(f.state.device.settings.offsets.asr,3);assert.equal(f.state.device.settings.volume,35);assert.equal(f.state.device.settings.enabled.asr,false);
  }finally{await o.close();}
 });
 test(`${browserName}: rapid preferences serialize writes and Stop remains actionable in Settings`,async()=>{
  const f=await fixture();f.state.device.playing=true;let release;f.state.writeWait=new Promise(r=>release=r);let requested;const first=new Promise(r=>requested=r);f.state.writeRequested=requested;
  const o=await open(f,browserName),{page}=o;
  try{
   await slide(page,'volume',40);await first;await slide(page,'volume',45);await settings(page);await page.locator('#enabled-asr').uncheck();
   assert.ok(await page.locator('#settings-stop').isEnabled());await page.locator('#settings-stop').click();await page.waitForFunction(()=>document.querySelector('#settings-stop').hidden);
   assert.equal(f.state.posts.filter(p=>p.url==='/api/settings').length,1);release();await page.waitForFunction(()=>document.querySelector('#settings-volume-value').textContent==='45%'&&document.querySelector('#preferences-feedback').textContent==='Saved to speaker');
   assert.equal(f.state.device.settings.volume,45);assert.equal(f.state.device.settings.enabled.asr,false);assert.equal(f.state.mutations,2);assert.deepEqual(f.state.posts.filter(p=>p.url==='/api/settings').map(p=>p.payload.expected_revision),[1,2]);
  }finally{release();await o.close();}
 });
 test(`${browserName}: Stop waits for authoritative playback completion`,async()=>{
  const f=await fixture();f.state.device.playing=true;f.state.stopStillPlaying=true;const o=await open(f,browserName),{page}=o;
  try{
   await page.locator('#stop').click();await page.waitForFunction(()=>document.querySelector('#action-feedback').textContent.includes('waiting for playback'));
   assert.equal(await page.locator('#readiness-text').textContent(),'Playing');assert.ok(await page.locator('#stop').isEnabled());
   if(process.env.OPENATHAN_UI_CAPTURE){await page.setViewportSize({width:390,height:844});await page.evaluate(()=>scrollTo(0,0));await page.screenshot({path:join(process.env.OPENATHAN_UI_CAPTURE,`phone-stop-pending-${browserName}.png`),fullPage:true});}
   await settings(page);assert.match(await page.locator('#settings-playback-feedback').textContent(),/waiting for playback/);assert.ok(await page.locator('#settings-stop').isEnabled());
   if(process.env.OPENATHAN_UI_CAPTURE){await page.evaluate(()=>scrollTo(0,0));await page.screenshot({path:join(process.env.OPENATHAN_UI_CAPTURE,`settings-stop-pending-${browserName}.png`),fullPage:true});}
   f.state.stopStillPlaying=false;f.state.actionDrop=true;await page.locator('#settings-stop').click();await page.waitForFunction(()=>document.querySelector('#settings-playback-feedback').textContent==='Playback stopped · confirmed after readback');assert.ok(await page.locator('#settings-stop').isHidden());
  }finally{await o.close();}
 });
 test(`${browserName}: sliders show drag values and coalesce keyboard adjustments`,async()=>{
  const f=await fixture(),o=await open(f,browserName),{page}=o;
  try{
   await page.locator('#volume').evaluate(el=>{el.value='50';el.dispatchEvent(new Event('input',{bubbles:true}));});assert.equal(await page.locator('#volume-value').textContent(),'50%');assert.equal(f.state.mutations,0);
   await page.locator('#volume').focus();for(let i=0;i<5;i++)await page.keyboard.press('ArrowRight');await page.waitForFunction(()=>document.querySelector('#volume-feedback').textContent==='Saved to speaker');assert.equal(f.state.mutations,1);assert.equal(f.state.device.settings.volume,55);
  }finally{await o.close();}
 });
 for(const key of ['settings','display','lights','time_format']){
  test(`${browserName}: ${key} lost responses require readback before another write`,async()=>{
   const f=await fixture();f.state.device.display={schema:1,supported:true,revision:1,brightness_percent:50,application:'applied'};f.state.device.lights={schema:1,supported:true,revision:1,application:'applied',settings:{enabled:true,brightness_percent:20}};
   const o=await open(f,browserName),{page}=o;
   const ids={settings:'preferences',display:'screen',lights:'lights',time_format:'format'},drops={settings:'drop',display:'screenDrop',lights:'lightDrop',time_format:'timeDrop'},fails={settings:'failRead',display:'screenFailRead',lights:'lightFailRead',time_format:'timeFailRead'};
   const change=async v=>key==='time_format'?page.locator('#time-format').selectOption(String(v)):slide(page,{settings:'settings-volume',display:'screen-brightness',lights:'lights-brightness'}[key],v);
   try{
    await settings(page);f.state[drops[key]]=true;f.state[fails[key]]=true;await change(key==='time_format'?12:30);await page.waitForFunction(id=>document.querySelector('#'+id+'-feedback').textContent.includes('before another write'),ids[key]);
    if(key==='settings')assert.ok(await page.locator('#skip').isDisabled());
    const writes=f.state.posts.filter(p=>p.url===({settings:'/api/settings',display:'/api/display',lights:'/api/lights',time_format:'/api/time-format'}[key])).length;
    await change(key==='time_format'?24:31);assert.equal(f.state.posts.filter(p=>p.url===({settings:'/api/settings',display:'/api/display',lights:'/api/lights',time_format:'/api/time-format'}[key])).length,writes);
    f.state[fails[key]]=false;await page.locator('#'+ids[key]+'-recovery button').first().click();await page.waitForFunction(id=>document.querySelector('#'+id+'-recovery button').textContent.includes('Retry'),ids[key]);
    await page.locator('#'+ids[key]+'-recovery button').first().click();await saved(page,ids[key]);
    assert.equal(key==='settings'?f.state.device.settings.volume:key==='display'?f.state.device.display.brightness_percent:key==='lights'?f.state.device.lights.settings.brightness_percent:f.state.device.time_format.hours,key==='time_format'?24:31);
   }finally{await o.close();}
  });
 }
 test(`${browserName}: conflict retains edits and retry starts from latest confirmed settings`,async()=>{
  const f=await fixture(),o=await open(f,browserName),{page}=o;
  try{
   f.state.device.revision++;f.state.device.settings.longitude=179.99999999999997;await slide(page,'volume',25);await page.waitForFunction(()=>document.querySelector('#volume-feedback').textContent.includes('another client'));
   assert.equal(await page.locator('#volume').inputValue(),'25');await page.locator('#volume-recovery button').first().click();await saved(page,'volume');assert.equal(f.state.device.settings.volume,25);assert.equal(f.state.device.settings.longitude,179.99999999999997);
  }finally{await o.close();}
 });
 for(const key of ['settings','display','lights','time_format'])for(const mode of ['saved','retry','verified',...(key==='time_format'?[]:['drag'])]){
  test(`${browserName}: ${key} ${mode} recovery preserves later preference edits`,async()=>{
   const f=await fixture();f.state.device.settings.latitude=43.6532123456789;f.state.device.settings.longitude=-79.3832123456789;f.state.device.playing=true;f.state.device.display={schema:1,supported:true,revision:1,brightness_percent:50,application:'applied'};f.state.device.lights={schema:1,supported:true,revision:1,application:'applied',settings:{enabled:true,brightness_percent:20}};
   const o=await open(f,browserName),{page}=o,path=key==='settings'?'settings':key==='time_format'?'time-format':key,read=key==='settings'?'status':path,group={settings:'preferences',display:'screen',lights:'lights',time_format:'format'}[key],id={settings:'settings-volume',display:'screen-brightness',lights:'lights-brightness',time_format:'time-format'}[key],store=()=>key==='settings'?f.state.device:f.state.device[key];let release,requested;const gate=new Promise(r=>release=r),started=new Promise(r=>requested=r);
   const edit=async value=>key==='time_format'?page.locator('#'+id).selectOption(String(value)):slide(page,id,value),value=()=>key==='settings'?store().settings.volume:key==='lights'?store().settings.brightness_percent:key==='time_format'?store().hours:store().brightness_percent;
   try{
    await settings(page);if(key==='settings')await page.locator('#latitude').fill('44.4');
    if(mode==='verified'){f.state[{settings:'drop',display:'screenDrop',lights:'lightDrop',time_format:'timeDrop'}[key]]=true;f.state[{settings:'failRead',display:'screenFailRead',lights:'lightFailRead',time_format:'timeFailRead'}[key]]=true;}
    else{store().revision++;if(key==='settings')store().settings.volume=80;else if(key==='lights')store().settings.brightness_percent=80;else if(key==='time_format')store().hours=24;else store().brightness_percent=80;}
    await edit(key==='time_format'?12:25);await page.waitForFunction(({group,verified})=>document.getElementById(group+'-feedback').textContent.includes(verified?'before another write':'another client'),{group,verified:mode==='verified'});
    if(mode==='verified')f.state[{settings:'failRead',display:'screenFailRead',lights:'lightFailRead',time_format:'timeFailRead'}[key]]=false;
    await page.route('**/api/'+read,async route=>{const raw=structuredClone(store());requested();await gate;await route.fulfill({status:200,json:raw});},{times:1});await page.locator('#'+group+'-recovery button')[mode==='saved'||mode==='drag'?'last':'first']().click();await started;
    assert.ok(await page.locator('#'+id).isEnabled());if(mode!=='verified')assert.ok(await page.locator('#settings-stop').isEnabled());
    if(mode==='drag')await page.locator('#'+id).evaluate(el=>{el.value='45';el.dispatchEvent(new Event('input',{bubbles:true}));});
    else{await edit(key==='time_format'?24:45);if(key==='settings')await page.locator('#enabled-asr').uncheck();if(key==='lights')await page.locator('#lights-enabled').uncheck();}
    assert.equal(f.state.posts.filter(p=>p.url==='/api/'+path).length,1);release();await page.waitForFunction(({group,mode})=>document.getElementById(group+'-recovery').hidden&&(mode==='drag'?/unsaved.*release/i.test(document.getElementById(group+'-feedback').textContent):document.getElementById(group+'-feedback').textContent==='Saved to speaker'),{group,mode});
    assert.ok(await page.locator('#'+group+'-recovery').isHidden());
    if(mode==='drag'){assert.equal(value(),80);assert.equal(await page.locator('#'+id).inputValue(),'45');assert.equal(await page.locator('#'+id+'-value').textContent(),'45%');assert.match(await page.locator('#'+group+'-feedback').textContent(),/unsaved.*release/i);assert.equal(f.state.posts.filter(p=>p.url==='/api/'+path).length,1);await page.locator('#'+id).evaluate(el=>el.dispatchEvent(new Event('change',{bubbles:true})));}
    await page.waitForFunction(group=>document.getElementById(group+'-feedback').textContent==='Saved to speaker',group);assert.equal(value(),key==='time_format'?24:45);assert.ok(await page.locator('#settings-stop').isEnabled());
    assert.deepEqual(f.state.posts.filter(p=>p.url==='/api/'+path).map(p=>p.payload.expected_revision),[1,2]);if(key==='settings'){assert.equal(f.state.device.settings.enabled.asr,mode==='drag');assert.equal(f.state.device.settings.latitude,43.6532123456789);assert.equal(f.state.device.settings.longitude,-79.3832123456789);assert.equal(await page.locator('#latitude').inputValue(),'44.4');}if(key==='lights')assert.equal(f.state.device.lights.settings.enabled,mode==='drag');
   }finally{release?.();await o.close();}
  });
 }
 for(const mode of ['saved','retry','drag'])test(`${browserName}: ${mode} recovery separates earlier keyboard timers from later input`,async()=>{
  const f=await fixture(),o=await open(f,browserName),{page}=o;let release,requested;const gate=new Promise(r=>release=r),started=new Promise(r=>requested=r);
  try{f.state.device.revision++;f.state.device.settings.volume=80;await slide(page,'volume',25);await page.waitForFunction(()=>document.getElementById('volume-recovery').textContent.includes('Use saved values'));await page.clock.install();await page.locator('#volume').focus();await page.keyboard.press('ArrowRight');await page.route('**/api/status',async route=>{const raw=structuredClone(f.state.device);requested();await gate;await route.fulfill({status:200,json:raw});},{times:1});await page.locator('#volume-recovery button')[mode==='retry'?'first':'last']().click();await started;if(mode==='drag')await page.locator('#volume').evaluate(el=>{el.value='45';el.dispatchEvent(new Event('input',{bubbles:true}));});await page.clock.runFor(400);release();await page.waitForFunction(mode=>document.getElementById('volume-recovery').hidden&&(mode==='drag'?/unsaved.*release/i.test(document.getElementById('volume-feedback').textContent):document.getElementById('volume-feedback').textContent==='Saved to speaker'),mode);assert.equal(f.state.device.settings.volume,mode==='retry'?26:80);assert.equal(f.state.mutations,mode==='retry'?1:0);assert.ok(await page.locator('#volume-recovery').isHidden());if(mode==='drag'){assert.equal(await page.locator('#volume').inputValue(),'45');assert.match(await page.locator('#volume-feedback').textContent(),/unsaved.*release/i);await page.locator('#volume').evaluate(el=>el.dispatchEvent(new Event('change',{bubbles:true})));await page.waitForFunction(()=>document.getElementById('volume-feedback').textContent==='Saved to speaker');assert.equal(f.state.device.settings.volume,45);assert.equal(f.state.mutations,1);}}
  finally{release?.();await o.close();}
 });
 test(`${browserName}: same-value recovery keeps a volume edit made after choosing saved values`,async()=>{
  const f=await fixture(),o=await open(f,browserName),{page}=o;let release,requested;const gate=new Promise(r=>release=r),started=new Promise(r=>requested=r);
  try{f.state.device.revision++;f.state.device.settings.volume=80;await slide(page,'volume',25);await page.waitForFunction(()=>document.getElementById('volume-recovery').textContent.includes('Use saved values'));await page.route('**/api/status',async route=>{const raw=structuredClone(f.state.device);requested();await gate;await route.fulfill({status:200,json:raw});},{times:1});await page.locator('#volume-recovery button').last().click();await started;await slide(page,'volume',45);await slide(page,'volume',25);release();await page.locator('#volume-recovery').waitFor({state:'hidden'});assert.ok(await page.locator('#volume-recovery').isHidden());await page.waitForFunction(()=>document.getElementById('volume-feedback').textContent==='Saved to speaker');assert.equal(f.state.device.settings.volume,25);assert.equal(f.state.mutations,1);}
  finally{release?.();await o.close();}
 });
 for(const id of ['volume','settings-volume','screen-brightness','lights-brightness']){
  test(`${browserName}: focused ${id} synchronizes confirmed values before the next keyboard edit`,async()=>{
   const f=await fixture();f.state.device.display={schema:1,supported:true,revision:1,brightness_percent:50,application:'applied'};f.state.device.lights={schema:1,supported:true,revision:1,application:'applied',settings:{enabled:true,brightness_percent:20}};const o=await open(f,browserName),{page}=o,key=id.includes('volume')?'settings':id==='screen-brightness'?'display':'lights',group=key==='settings'?id==='volume'?'volume':'preferences':key==='display'?'screen':'lights',store=key==='settings'?f.state.device:f.state.device[key];
   try{if(id!=='volume')await settings(page);await page.locator('#'+id).focus();const poll=page.waitForResponse(r=>r.url().endsWith('/api/status')&&r.request().method()==='GET'&&r.status()===200);store.revision++;if(key==='settings')store.settings.volume=80;else if(key==='lights')store.settings.brightness_percent=80;else store.brightness_percent=80;await poll;await page.waitForFunction(id=>document.getElementById(id+'-value').textContent==='80%',id);assert.equal(await page.locator('#'+id).inputValue(),'80');assert.equal(await page.evaluate(()=>document.activeElement.id),id);await page.keyboard.press('ArrowRight');await page.waitForFunction(group=>document.getElementById(group+'-feedback').textContent==='Saved to speaker',group);assert.equal(key==='settings'?store.settings.volume:key==='lights'?store.settings.brightness_percent:store.brightness_percent,81);const writes=f.state.posts.filter(p=>p.url===({settings:'/api/settings',display:'/api/display',lights:'/api/lights'}[key]));assert.equal(writes.length,1);assert.equal(writes[0].payload.expected_revision,2);}
   finally{await o.close();}
  });
  test(`${browserName}: unreleased ${id} retains its drag value across a confirmed remote change`,async()=>{
   const f=await fixture();f.state.device.display={schema:1,supported:true,revision:1,brightness_percent:50,application:'applied'};f.state.device.lights={schema:1,supported:true,revision:1,application:'applied',settings:{enabled:true,brightness_percent:20}};const o=await open(f,browserName),{page}=o,key=id.includes('volume')?'settings':id==='screen-brightness'?'display':'lights',group=key==='settings'?id==='volume'?'volume':'preferences':key==='display'?'screen':'lights',store=key==='settings'?f.state.device:f.state.device[key];
   try{if(id!=='volume')await settings(page);const range=page.locator('#'+id);await range.focus();const box=await range.boundingBox(),fraction=await range.evaluate(el=>(Number(el.value)-Number(el.min))/(Number(el.max)-Number(el.min)));await page.mouse.move(box.x+10+(box.width-20)*fraction,box.y+box.height/2);await page.mouse.down();await page.mouse.move(box.x+10+(box.width-20)*0.4,box.y+box.height/2);const dragged=await range.inputValue();assert.ok(+dragged>=30&&+dragged<=50);const poll=page.waitForResponse(r=>r.url().endsWith('/api/status')&&r.request().method()==='GET'&&r.status()===200);store.revision++;if(key==='settings')store.settings.volume=80;else if(key==='lights')store.settings.brightness_percent=80;else store.brightness_percent=80;await poll;await page.waitForFunction(()=>!loading);assert.equal(await range.inputValue(),dragged);assert.equal(await page.locator('#'+id+'-value').textContent(),dragged+'%');assert.equal(f.state.posts.filter(p=>p.url===({settings:'/api/settings',display:'/api/display',lights:'/api/lights'}[key])).length,0);await page.mouse.up();await page.waitForFunction(group=>document.getElementById(group+'-recovery').textContent.includes('Retry'),group);await page.locator('#'+group+'-recovery button').first().click();await page.waitForFunction(group=>document.getElementById(group+'-feedback').textContent==='Saved to speaker',group);assert.equal(key==='settings'?store.settings.volume:key==='lights'?store.settings.brightness_percent:store.brightness_percent,+dragged);}
   finally{await page.mouse.up();await o.close();}
  });
 }
 test(`${browserName}: saved prayer recovery keeps a newer draft and later automatic preferences`,async()=>{
  const f=await fixture(),o=await open(f,browserName),{page}=o;let release,requested;const gate=new Promise(r=>release=r),started=new Promise(r=>requested=r);
  try{await settings(page);await page.locator('#latitude').fill('44.4');await page.locator('#preview').click();await page.waitForFunction(()=>!document.getElementById('confirm').hidden);f.state.device.settings.latitude=45.123456789;f.state.device.settings.method='north_america';f.state.device.revision++;await page.locator('#confirm').click();await page.waitForFunction(()=>document.getElementById('prayer-recovery').textContent.includes('Use saved values'));await page.route('**/api/status',async route=>{const raw=structuredClone(f.state.device);requested();await gate;await route.fulfill({status:200,json:raw});},{times:1});await page.locator('#prayer-recovery button').last().click();await started;await page.locator('#latitude').fill('46.6');await page.locator('#method').selectOption('karachi');await slide(page,'settings-volume',45);release();await page.locator('#prayer-recovery').waitFor({state:'hidden'});assert.ok(await page.locator('#prayer-recovery').isHidden());await page.waitForFunction(()=>document.getElementById('preferences-feedback').textContent==='Saved to speaker');assert.equal(await page.locator('#latitude').inputValue(),'46.6');assert.equal(await page.locator('#method').inputValue(),'karachi');assert.match(await page.locator('#prayer-feedback').textContent(),/draft|preview/i);assert.ok(await page.locator('#confirm').isHidden());assert.equal(f.state.device.settings.latitude,45.123456789);assert.equal(f.state.device.settings.method,'north_america');assert.equal(f.state.device.settings.volume,45);await page.locator('#preview').click();await page.waitForFunction(()=>!document.getElementById('confirm').hidden);await page.locator('#confirm').click();await page.waitForFunction(()=>document.getElementById('prayer-feedback').textContent==='Prayer settings saved');assert.equal(f.state.device.settings.latitude,46.6);assert.equal(f.state.device.settings.method,'karachi');assert.equal(f.state.mutations,2);}
  finally{release?.();await o.close();}
 });
 test(`${browserName}: using saved preferences preserves a separate prayer draft`,async()=>{
  const f=await fixture(),o=await open(f,browserName),{page}=o;
  try{await settings(page);await page.locator('#latitude').fill('45.2');f.state.device.revision++;await slide(page,'settings-volume',20);await page.waitForFunction(()=>document.querySelector('#preferences-feedback').textContent.includes('another client'));await page.locator('#preferences-recovery button').last().click();await page.waitForFunction(()=>document.querySelector('#preferences-recovery').hidden);assert.equal(await page.locator('#settings-volume').inputValue(),'70');assert.equal(await page.locator('#latitude').inputValue(),'45.2');assert.ok(await page.locator('#discard').isVisible());}
  finally{await o.close();}
 });
 test(`${browserName}: optional hardware, test banner, applying and failures stay beside their controls`,async()=>{
  const f=await fixture();f.state.device.test_mode=true;const o=await open(f,browserName),{page}=o;
  try{
   assert.ok(await page.locator('#test-banner').isVisible());assert.match(await page.locator('#test-banner').textContent(),/isolated test settings/);await settings(page);assert.ok(await page.locator('#hardware-group').isHidden());
   f.state.device.display={schema:1,supported:true,revision:1,brightness_percent:50,application:'output_unavailable'};f.state.device.application='volume_pending';await page.locator('#refresh').click();await page.waitForFunction(()=>!document.querySelector('#hardware-group').hidden);assert.match(await page.locator('#preferences-feedback').textContent(),/applying/);assert.match(await page.locator('#screen-feedback').textContent(),/unavailable/);
   f.state.screenSaveFail=true;await slide(page,'screen-brightness',80);await page.waitForFunction(()=>document.querySelector('#screen-feedback').textContent.includes('storage'));assert.equal(await page.locator('#screen-brightness').inputValue(),'80');assert.ok(await page.locator('#screen-brightness').isDisabled());assert.ok(await page.locator('#screen-recovery').isVisible());assert.ok(await page.locator('#screen-recovery button').first().isDisabled());
  }finally{await o.close();}
 });
 test(`${browserName}: unreadable light preferences disable their controls without affecting prayers`,async()=>{
  const f=await fixture();f.state.device.lights={schema:1,supported:true,revision:0,application:'storage_fault'};const o=await open(f,browserName),{page}=o;
  try{await settings(page);assert.ok(await page.locator('#lights-enabled').isDisabled());assert.ok(await page.locator('#lights-brightness').isDisabled());assert.match(await page.locator('#lights-feedback').textContent(),/unavailable/);assert.ok(await page.locator('#enabled-asr').isEnabled());assert.equal(f.state.lightMutations,0);}
  finally{await o.close();}
 });
 test(`${browserName}: device-local format and date ignore browser timezone, and polls are quiet`,async()=>{
  const f=await fixture(),o=await open(f,browserName,{timezoneId:'Pacific/Honolulu'}),{page}=o;
  try{
   assert.equal(await page.locator('#next-time').textContent(),'15:45');assert.match(await page.locator('#device-date').textContent(),/25/);await settings(page);await page.locator('#time-format').selectOption('12');await saved(page,'format');await page.locator('[data-view="today"]').click();assert.equal(await page.locator('#next-time').textContent(),'3:45 PM');
   await page.evaluate(()=>{window.changes=0;new MutationObserver(m=>window.changes+=m.length).observe(document.querySelector('#readiness-text'),{subtree:true,childList:true,characterData:true});});await refresh(page);assert.equal(await page.evaluate(()=>window.changes),0);
  }finally{await o.close();}
 });
 for(const helper of [false,true]){
  test(`${browserName}: first run ${helper?'helper requires ready preview':'manual can finish waiting for clock'}`,async()=>{
   const f=await fixture();f.state.device.setup='incomplete';f.state.device.automatic_ready=false;f.state.device.clock_ready=false;f.state.device.schedule={state:'waiting_for_time'};
   const o=await open(f,browserName),{page}=o;
   try{
    if(helper){await page.evaluate(()=>location.hash='v=1&latitude=43.65&longitude=-79.38&source=browser&timezone=America%2FToronto');await page.waitForFunction(()=>document.querySelector('#latitude').value==='43.65');assert.equal(await page.evaluate(()=>location.hash),'');}
    else{await page.locator('#latitude').fill('43.65');await page.locator('#longitude').fill('-79.38');await page.locator('#timezone').fill('America/Toronto');}
    await page.locator('#setup-next').click();await page.locator('#method').selectOption('north_america');await page.locator('#setup-next').click();await page.waitForFunction(()=>!document.querySelector('#prayer-preview').hidden);assert.equal(f.state.mutations,0);
    if(helper){assert.ok(await page.locator('#confirm').isDisabled());f.state.device.clock_ready=true;f.state.device.schedule=initial().schedule;await page.locator('#refresh').click();await page.locator('#preview').click();await page.waitForFunction(()=>!document.querySelector('#confirm').disabled);}
    else assert.match(await page.locator('#preview-warning').textContent(),/announcements will wait/);
    await page.locator('#confirm').click();await page.waitForFunction(()=>document.querySelector('#settings-view').hidden);assert.equal(f.state.mutations,1);assert.equal(f.state.posts.filter(p=>p.url==='/api/activate').length,1);
   }finally{await o.close();}
  });
 }
 test(`${browserName}: pending location survives failed status/timezones and rejects unsupported zones`,async()=>{
  const f=await fixture();f.state.failRead=true;f.state.failTimezones=true;
  const browser=await ({chromium,webkit}[browserName]).launch({headless:true}),page=await browser.newPage({httpCredentials:{username:'admin',password:'browser test password'}});
  try{
   await page.goto(f.url+'/#v=1&latitude=44.4&longitude=-79.2&source=ip&timezone=Invented%2FZone&accuracy=40');await page.waitForFunction(()=>document.querySelector('#prayer-feedback').textContent.includes('Timezone list unavailable'));assert.equal(await page.evaluate(()=>location.hash),'');assert.equal(f.state.mutations,0);
   f.state.failRead=false;f.state.failTimezones=false;await page.locator('#reconnect').click();await page.waitForFunction(()=>document.querySelector('#latitude').value==='44.4');assert.equal(await page.locator('#timezone').inputValue(),'');assert.match(await page.locator('#location-feedback').textContent(),/Approximate IP location.*40 km/);assert.equal(f.state.mutations,0);
  }finally{await browser.close();await f.close();}
 });
 test(`${browserName}: outdated preview cannot confirm newer drafts or remote calculation changes`,async()=>{
  const f=await fixture(),o=await open(f,browserName),{page}=o;let release;f.state.previewWait=new Promise(r=>release=r);
  try{
   await settings(page);await page.locator('#latitude').fill('44.4');await page.locator('#preview').click();await page.locator('#longitude').fill('-78');release();await page.waitForTimeout(100);assert.ok(await page.locator('#confirm').isHidden());assert.equal(await page.locator('#longitude').inputValue(),'-78');
   await page.locator('#preview').click();await page.waitForFunction(()=>!document.querySelector('#confirm').hidden);f.state.device.revision++;f.state.device.settings.method='north_america';await page.locator('#refresh').click();await page.waitForFunction(()=>document.querySelector('#confirm').hidden);assert.equal(await page.locator('#latitude').inputValue(),'44.4');assert.equal(f.state.mutations,0);
  }finally{release();await o.close();}
 });
 for(const width of [320,390,1280])for(const scale of [1,2])for(const hardware of [false,true]){
  test(`${browserName}: Settings keyboard order at ${width}px ${scale}x with ${hardware?'supported':'absent'} hardware`,async()=>{
   const f=await fixture();f.state.device.firmware={version:'v0.2.0',state:'current',result:'',error:''};
   if(hardware){f.state.device.display={schema:1,supported:true,revision:1,brightness_percent:50,application:'applied'};f.state.device.lights={schema:1,supported:true,revision:1,application:'applied',settings:{enabled:true,brightness_percent:20}};}
   const o=await open(f,browserName,{viewport:{width,height:900}}),{page}=o,tabKey=browserName==='webkit'&&process.platform==='darwin'?'Alt+Tab':'Tab';
   try{
    await settings(page);await page.evaluate(scale=>document.documentElement.style.fontSize=16*scale+'px',scale);
    const headings=['preferences-heading','prayer-heading',...(hardware?['hardware-heading']:[]),'format-heading','firmware-title'];
    const boxes=await page.evaluate(()=>Array.from(document.querySelectorAll('.settings-grid .setting-group')).filter(el=>el.getBoundingClientRect().height).map(el=>({heading:el.getAttribute('aria-labelledby'),...Object.fromEntries(['x','y','bottom'].map(key=>[key,el.getBoundingClientRect()[key]]))})));
    if(width<768)assert.deepEqual([...boxes].sort((a,b)=>a.y-b.y).map(box=>box.heading),headings);
    else{const prefs=boxes.find(box=>box.heading==='preferences-heading'),prayer=boxes.find(box=>box.heading==='prayer-heading'),extras=boxes.filter(box=>!['preferences-heading','prayer-heading'].includes(box.heading));assert.ok(prayer.x>prefs.x);assert.equal(prayer.y,prefs.y);assert.ok(extras.every(box=>box.x===prefs.x));assert.ok(Math.abs(extras[0].y-prefs.bottom)<1,'Desktop preferences stay adjacent to the next group');}
    const controls=['#enabled-dhuhr','#enabled-asr','#enabled-maghrib','#enabled-isha','#settings-volume','#find-location','#latitude','#longitude','#timezone','#method','#asr','#calculation-fields summary','#preview',...(hardware?['#screen-brightness','#lights-enabled','#lights-brightness']:[]),'#time-format','#firmware-check','#refresh'];
    await page.locator('#enabled-fajr').focus();
    for(const selector of controls){await page.keyboard.press(tabKey);assert.ok(await page.locator(selector).evaluate(el=>el===document.activeElement),`Next keyboard stop should be ${selector}; got ${await page.evaluate(()=>document.activeElement.id||document.activeElement.tagName)}`);}
    if(process.env.OPENATHAN_UI_KEYBOARD_CAPTURE&&browserName==='chromium'&&hardware&&(scale===1||width===320)){await page.evaluate(()=>{document.activeElement.blur();scrollTo(0,0);});await page.screenshot({path:join(process.env.OPENATHAN_UI_KEYBOARD_CAPTURE,`settings-${width}-${scale}x.png`),fullPage:true});}
    f.state.device.setup='incomplete';f.state.device.automatic_ready=false;await page.locator('#refresh').click();await page.waitForFunction(()=>!document.getElementById('setup-progress').hidden);
    for(const id of ['preferences-heading','hardware-group','format-group','firmware-section'])assert.ok(await page.locator('#'+id).isHidden(),id+' stays outside first run');
    assert.ok(await page.locator('#find-location').isVisible());
    f.state.device.setup='active';f.state.device.automatic_ready=true;await page.locator('#refresh').click();await page.waitForFunction(()=>document.getElementById('setup-progress').hidden);
    for(const id of ['preferences-heading','format-group','firmware-section',...(hardware?['hardware-group']:[])])assert.ok(await page.locator('#'+id).isVisible(),id+' returns after setup');
    assert.equal(f.state.mutations,0);
   }finally{await o.close();}
  });
 }
 test(`${browserName}: narrow, desktop, enlarged-text and keyboard layouts preserve controls`,async()=>{
  const f=await fixture(),o=await open(f,browserName),{page}=o;
  try{
   for(const hours of [12,24]){
    f.state.device.time_format.hours=hours;f.state.device.time_format.revision++;await refresh(page);
    for(const font of ['', 'Verdana, sans-serif'])for(const width of [320,390,1280])for(const scale of [1,2]){
     await page.setViewportSize({width,height:950});await page.evaluate(({scale,font})=>{document.documentElement.style.fontSize=16*scale+'px';if(font)document.documentElement.style.setProperty('--font',font);else document.documentElement.style.removeProperty('--font');},{scale,font});
     for(const view of ['today','settings']){
      await page.locator('[data-view="'+view+'"]').click();const layout=await page.evaluate(()=>({overflow:document.documentElement.scrollWidth>innerWidth,elements:Array.from(document.querySelectorAll('main *')).filter(el=>{const r=el.getBoundingClientRect();return r.width&&((r.right>innerWidth+1)||(r.left< -1)||el.scrollWidth>el.clientWidth+1);}).map(el=>el.id||el.className||el.tagName+':'+el.textContent.trim().slice(0,30))}));assert.equal(layout.overflow,false,`${width}px ${scale}x ${view} ${hours}h ${font||'system'}: ${layout.elements.join(', ')}`);
      const small=await page.locator('button:visible,input[type="range"]:visible,select:visible').evaluateAll(els=>els.filter(el=>{const r=el.getBoundingClientRect();return r.height<44||r.width<44;}).map(el=>el.id||el.textContent));assert.deepEqual(small,[]);
      if(view==='settings'){await page.keyboard.press('Tab');await page.locator('#time-format').focus();const ring=await page.locator('#time-format').evaluate(el=>{const s=getComputedStyle(el.parentElement);return {width:s.outlineWidth,style:s.outlineStyle};});assert.deepEqual(ring,{width:'3px',style:'solid'});}
     }
    }
   }
   await page.evaluate(()=>{document.documentElement.style.fontSize='16px';document.documentElement.style.removeProperty('--font');});await page.setViewportSize({width:390,height:844});await page.locator('[data-view="today"]').click();await page.locator('#volume').focus();// Safari on macOS uses Option-Tab to include buttons in native keyboard traversal.
   await page.keyboard.press(browserName==='webkit'&&process.platform==='darwin'?'Alt+Tab':'Tab');assert.equal(await page.evaluate(()=>document.activeElement.id),'skip');
   if(process.env.OPENATHAN_UI_CAPTURE){for(const view of ['today','settings']){await page.locator('[data-view="'+view+'"]').click();await page.screenshot({path:join(process.env.OPENATHAN_UI_CAPTURE,`${view}-390-${browserName}.png`),fullPage:true});}await page.setViewportSize({width:1280,height:900});await page.locator('[data-view="today"]').click();await page.screenshot({path:join(process.env.OPENATHAN_UI_CAPTURE,`today-desktop-${browserName}.png`),fullPage:true});}
  }finally{await o.close();}
 });
 for(const key of ['display','lights','time_format']){
  test(`${browserName}: ${key} conflict keeps edits and its independent revision`,async()=>{
   const f=await fixture();f.state.device.display={schema:1,supported:true,revision:1,brightness_percent:50,application:'applied'};f.state.device.lights={schema:1,supported:true,revision:1,application:'applied',settings:{enabled:true,brightness_percent:20}};
   const o=await open(f,browserName),{page}=o,id={display:'screen',lights:'lights',time_format:'format'}[key];
   try{await settings(page);f.state.device[key].revision++;
    if(key==='time_format')await page.locator('#time-format').selectOption('12');else await slide(page,key==='display'?'screen-brightness':'lights-brightness',37);
    await page.waitForFunction(id=>document.querySelector('#'+id+'-feedback').textContent.includes('another client'),id);
    await page.locator('#'+id+'-recovery button').first().click();await saved(page,id);assert.equal(f.state.device.revision,1);assert.equal(f.state.device[key].revision,3);
   }finally{await o.close();}
  });
 }
 test(`${browserName}: successive enabled-prayer edits clear acknowledged nested patches`,async()=>{
  const f=await fixture();let release;f.state.writeWait=new Promise(r=>release=r);let requested;const first=new Promise(r=>requested=r);f.state.writeRequested=requested;
  const o=await open(f,browserName),{page}=o;
  try{
   await settings(page);await page.locator('#enabled-asr').uncheck();await first;await page.locator('#enabled-fajr').uncheck();release();await page.waitForFunction(()=>document.querySelector('#preferences-feedback').textContent==='Saved to speaker');
   f.state.device.revision++;f.state.device.settings.volume=80;await page.locator('#refresh').click();await page.waitForFunction(()=>document.querySelector('#settings-volume-value').textContent==='80%');assert.ok(await page.locator('#preferences-recovery').isHidden());assert.equal(f.state.mutations,2);
  }finally{release();await o.close();}
 });
 test(`${browserName}: lost committed response is verified once without repeating a save`,async()=>{
  const f=await fixture(),o=await open(f,browserName),{page}=o;
  try{f.state.drop=true;await slide(page,'volume',38);await saved(page,'volume');assert.equal(f.state.mutations,1);assert.equal(f.state.device.settings.volume,38);assert.ok(await page.locator('#volume-recovery').isHidden());}
  finally{await o.close();}
 });
 test(`${browserName}: queued Skip binds the displayed occurrence and lost actions reconcile`,async()=>{
  const f=await fixture();let release;f.state.writeWait=new Promise(r=>release=r);let requested;const first=new Promise(r=>requested=r);f.state.writeRequested=requested;
  const o=await open(f,browserName),{page}=o;
  try{
   await slide(page,'volume',45);await first;await page.locator('#skip').click();f.state.device.next={...f.state.device.next,name:'Maghrib',prayer:3,...f.state.device.schedule.times[4]};release();await page.waitForFunction(()=>document.querySelector('#action-feedback').textContent.includes('changed'));
   assert.equal(f.state.device.skip,undefined);assert.equal(f.state.posts.find(p=>p.url==='/api/skip').payload.occurrence.name,'Asr');
   f.state.actionDrop=true;f.state.failRead=true;await page.locator('#skip').click();await page.waitForFunction(()=>document.querySelector('#action-feedback').textContent.includes('unconfirmed'));assert.ok(await page.locator('#skip').isDisabled());
   f.state.failRead=false;await page.locator('#reconnect').click();await page.waitForFunction(()=>document.querySelector('#skip').textContent==='Restore Maghrib today'&&!document.querySelector('#skip').disabled);assert.equal(f.state.posts.filter(p=>p.url==='/api/skip').length,2);
  }finally{release();await o.close();}
 });
 test(`${browserName}: prayer-save conflict requires fresh preview and keeps browser navigation warning`,async()=>{
  const f=await fixture(),o=await open(f,browserName),{page}=o;
  try{
   await settings(page);await page.locator('#latitude').fill('45.2');await page.locator('#preview').click();await page.waitForFunction(()=>!document.querySelector('#confirm').hidden);
   f.state.device.revision++;f.state.device.settings.method='north_america';await page.locator('#confirm').click();await page.waitForFunction(()=>document.querySelector('#prayer-feedback').textContent.includes('not confirmed'));assert.equal(f.state.mutations,0);
   await page.locator('#prayer-recovery button').first().click();await page.waitForFunction(()=>document.querySelector('#confirm').hidden);assert.ok(await page.locator('#confirm').isHidden());assert.equal(await page.locator('#latitude').inputValue(),'45.2');assert.equal(f.state.mutations,0);
   let dismissed=false;page.once('dialog',async d=>{dismissed=d.type()==='beforeunload';await d.dismiss();});await page.goto('about:blank',{timeout:3000}).catch(()=>{});assert.ok(dismissed);assert.ok(page.url().startsWith(f.url));
  }finally{await o.close();}
 });
 for(const useSaved of [false,true]){
  test(`${browserName}: preference conflict recovery ${useSaved?'discards':'retries'} edits and invalidates a stale prayer preview`,async()=>{
   const f=await fixture(),o=await open(f,browserName),{page}=o;
   try{
    await settings(page);await page.locator('#latitude').fill('44.4');await page.locator('#preview').click();await page.waitForFunction(()=>!document.querySelector('#confirm').hidden);
    f.state.device.settings.method='north_america';f.state.device.revision++;
    await slide(page,'settings-volume',25);await page.waitForFunction(()=>document.querySelector('#preferences-feedback').textContent.includes('another client'));
    await page.locator('#preferences-recovery button').nth(useSaved?1:0).click();await page.waitForFunction(()=>document.querySelector('#preferences-recovery').hidden);await saved(page,'preferences');
    assert.ok(await page.locator('#confirm').isHidden());assert.equal(await page.locator('#latitude').inputValue(),'44.4');assert.equal(f.state.device.settings.method,'north_america');assert.equal(f.state.device.settings.volume,useSaved?70:25);
    await page.locator('#preview').click();await page.waitForFunction(()=>!document.querySelector('#confirm').hidden);await page.locator('#confirm').click();await page.waitForFunction(()=>document.querySelector('#prayer-feedback').textContent==='Prayer settings saved');assert.equal(f.state.device.settings.latitude,44.4);
   }finally{await o.close();}
  });
 }
 for(const restore of [false,true])for(const readback of [false,true]){
  test(`${browserName}: delayed ${restore?'Restore':'Skip'} ${readback?'readback':'response'} cannot reverse a confirmed Stop`,async()=>{
   const f=await fixture();f.state.device.playing=true;if(restore)f.state.device.skip={day:f.state.device.next.day,prayer:f.state.device.next.prayer};
   const o=await open(f,browserName),{page}=o;let release,requested,oldState,actionStarted=false;const gate=new Promise(r=>release=r),started=new Promise(r=>requested=r);
   try{
    if(readback)await page.route('**/api/status',async route=>{if(!actionStarted){await route.continue();return;}actionStarted=false;const raw=structuredClone(f.state.device);requested();await gate;await route.fulfill({status:200,json:raw});});
    await page.route(restore?'**/api/cancel-skip':'**/api/skip',async route=>{
     if(restore)delete f.state.device.skip;else f.state.device.skip={day:f.state.device.next.day,prayer:f.state.device.next.prayer};oldState=structuredClone(f.state.device);actionStarted=true;
     if(readback){await route.fulfill({status:200,body:'{'});return;}requested();await gate;await route.fulfill({status:200,json:oldState});
    });
    await page.locator('#skip').click();await started;await page.locator('#stop').click();await page.waitForFunction(()=>document.querySelector('#action-feedback').textContent==='Playback stopped');assert.equal(f.state.device.playing,false);release();
    await page.waitForFunction(()=>!document.querySelector('#skip').disabled);assert.ok(await page.locator('#stop').isHidden());assert.notEqual(await page.locator('#readiness-text').textContent(),'Playing');assert.equal(await page.locator('#skip').textContent(),restore?'Skip Asr today':'Restore Asr today');
    await settings(page);assert.ok(await page.locator('#settings-stop').isHidden());
   }finally{release();await o.close();}
  });
 }
 test(`${browserName}: initial unreadable prayer storage is a connected device fault with independent preferences`,async()=>{
  const f=await fixture();delete f.state.device.settings;f.state.device.revision=0;f.state.device.setup='storage_fault';f.state.device.application='storage_fault';f.state.device.clock_ready=false;f.state.device.automatic_ready=false;f.state.device.scheduler_fault='durable_state_unavailable';f.state.device.schedule={state:'setup_required'};
  const o=await open(f,browserName),{page}=o;
  try{
   assert.ok(await page.locator('#connection-banner').isHidden());assert.equal(await page.locator('#readiness-text').textContent(),'Saved storage unavailable');assert.match(await page.locator('#times').textContent(),/storage/i);assert.ok(await page.locator('#volume').isDisabled());assert.equal(await page.locator('#volume-value').textContent(),'—');assert.ok(await page.locator('#skip').isDisabled());
   await settings(page);assert.ok(await page.locator('#latitude').isDisabled());assert.ok(await page.locator('#enabled-asr').isDisabled());assert.match(await page.locator('#prayer-feedback').textContent(),/storage/i);assert.ok(await page.locator('#time-format').isEnabled());await page.locator('#time-format').selectOption('12');await saved(page,'format');assert.equal(f.state.device.time_format.hours,12);assert.equal(f.state.mutations,0);
  }finally{await o.close();}
 });
 for(const helper of [false,true]){
  test(`${browserName}: storage recovery opens setup and ${helper?'keeps helper confirmation gated':'allows manual completion while waiting'}`,async()=>{
   const f=await fixture(),restored=initial();restored.setup='incomplete';restored.automatic_ready=false;restored.clock_ready=false;restored.schedule={state:'waiting_for_time'};
   delete f.state.device.settings;f.state.device.revision=0;f.state.device.setup='storage_fault';f.state.device.application='storage_fault';f.state.device.automatic_ready=false;f.state.device.schedule={state:'setup_required'};
   const o=await open(f,browserName),{page}=o;
   try{
    assert.ok(await page.locator('#today-view').isVisible());await page.locator('[data-view="today"]').focus();
    if(helper){await page.evaluate(()=>location.hash='v=1&latitude=43.65&longitude=-79.38&source=browser&timezone=America%2FToronto');await page.waitForFunction(()=>location.hash==='');}
    const poll=page.waitForResponse(r=>r.url().endsWith('/api/status')&&r.request().method()==='GET'&&r.status()===200);f.state.device=restored;await poll;await page.waitForFunction(()=>firstRun);
    assert.ok(await page.locator('#settings-view').isVisible());assert.ok(await page.locator('#today-view').isHidden());assert.ok(await page.locator('.navigation').isHidden());assert.equal(await page.evaluate(()=>document.activeElement.id),'main');assert.equal(f.state.mutations,0);
    if(helper)await page.waitForFunction(()=>document.getElementById('latitude').value==='43.65');else{for(const id of ['latitude','longitude','timezone','method'])assert.equal(await page.locator('#'+id).inputValue(),'');await page.locator('#latitude').fill('43.65');await page.locator('#longitude').fill('-79.38');await page.locator('#timezone').fill('America/Toronto');}
    await page.locator('#setup-next').click();await page.locator('#method').selectOption('north_america');await page.locator('#setup-next').click();await page.waitForFunction(()=>!document.getElementById('prayer-preview').hidden);
    if(helper){assert.ok(await page.locator('#confirm').isDisabled());const ready=page.waitForResponse(r=>r.url().endsWith('/api/status')&&r.request().method()==='GET'&&r.status()===200);f.state.device.clock_ready=true;f.state.device.schedule=initial().schedule;await ready;await page.waitForFunction(()=>snapshot.clock_ready);await page.locator('#preview').click();await page.waitForFunction(()=>!document.getElementById('confirm').disabled);}else{assert.match(await page.locator('#preview-warning').textContent(),/announcements will wait/);assert.ok(await page.locator('#confirm').isEnabled());}
    assert.equal(f.state.mutations,0);await page.locator('#confirm').click();await page.waitForFunction(()=>document.getElementById('settings-view').hidden);assert.ok(await page.locator('.navigation').isVisible());assert.equal(f.state.mutations,1);const writes=f.state.posts.filter(p=>p.url==='/api/activate');assert.equal(writes.length,1);assert.equal(writes[0].payload.expected_revision,1);assert.equal(f.state.device.settings.latitude,43.65);
   }finally{await o.close();}
  });
 }
 for(const view of ['today','settings']){
  test(`${browserName}: late incomplete-setup recovery from ${view} preserves drafts, focus and Stop without repeated poll navigation`,async()=>{
   const f=await fixture();f.state.device.playing=true;const restored=structuredClone(f.state.device);restored.setup='incomplete';restored.automatic_ready=false;const o=await open(f,browserName),{page}=o;
   try{
    await settings(page);await page.locator('#latitude').fill('44.4');await page.locator('#preview').click();await page.waitForFunction(()=>!document.getElementById('confirm').hidden);if(view==='today'){await page.locator('[data-view="today"]').click();await page.locator('#stop').focus();}else await page.locator('#find-location').focus();
    let poll=page.waitForResponse(r=>r.url().endsWith('/api/status')&&r.request().method()==='GET'&&r.status()===200);delete f.state.device.settings;f.state.device.revision=0;f.state.device.setup='storage_fault';f.state.device.application='storage_fault';f.state.device.automatic_ready=false;f.state.device.schedule={state:'setup_required'};await poll;await page.waitForFunction(()=>snapshot.setup==='storage_fault');
    poll=page.waitForResponse(r=>r.url().endsWith('/api/status')&&r.request().method()==='GET'&&r.status()===200);f.state.device=restored;await poll;await page.waitForFunction(()=>firstRun);
    assert.ok(await page.locator('#settings-view').isVisible());assert.ok(await page.locator('.navigation').isHidden());assert.equal(await page.locator('#latitude').inputValue(),'44.4');assert.ok(await page.locator('#confirm').isHidden());assert.equal(await page.evaluate(()=>document.activeElement.id),view==='today'?'main':'find-location');assert.ok(await page.locator('#settings-stop').isEnabled());
    await page.locator('#settings-stop').click();await page.waitForFunction(()=>document.getElementById('settings-stop').hidden);await page.locator('#latitude').fill('44.6');await page.evaluate(()=>{window.setupFeedbackChanges=0;new MutationObserver(m=>window.setupFeedbackChanges+=m.length).observe(document.getElementById('prayer-feedback'),{subtree:true,childList:true,characterData:true});});
    poll=page.waitForResponse(r=>r.url().endsWith('/api/status')&&r.request().method()==='GET'&&r.status()===200);await poll;await page.waitForFunction(()=>!loading);assert.equal(await page.evaluate(()=>document.activeElement.id),'latitude');assert.equal(await page.locator('#latitude').inputValue(),'44.6');assert.equal(await page.evaluate(()=>window.setupFeedbackChanges),0);assert.equal(f.state.mutations,0);
   }finally{await o.close();}
  });
 }
 test(`${browserName}: storage recovery into active setup retains Today and navigation`,async()=>{
  const f=await fixture(),restored=initial();delete f.state.device.settings;f.state.device.revision=0;f.state.device.setup='storage_fault';f.state.device.application='storage_fault';f.state.device.automatic_ready=false;f.state.device.schedule={state:'setup_required'};const o=await open(f,browserName),{page}=o;
  try{const poll=page.waitForResponse(r=>r.url().endsWith('/api/status')&&r.request().method()==='GET'&&r.status()===200);f.state.device=restored;await poll;await page.waitForFunction(()=>snapshot.setup==='active');assert.ok(await page.locator('#today-view').isVisible());assert.ok(await page.locator('#settings-view').isHidden());assert.ok(await page.locator('.navigation').isVisible());assert.equal(f.state.mutations,0);}finally{await o.close();}
 });
 test(`${browserName}: prayer storage loss preserves drafts and Stop until saved state recovers`,async()=>{
  const f=await fixture();f.state.device.playing=true;const o=await open(f,browserName),{page}=o;
  try{
   await settings(page);await page.locator('#latitude').fill('44.4');await page.locator('#preview').click();await page.waitForFunction(()=>!document.querySelector('#confirm').hidden);const confirmed=structuredClone(f.state.device);
   delete f.state.device.settings;f.state.device.revision=0;f.state.device.setup='storage_fault';f.state.device.application='storage_fault';f.state.device.automatic_ready=false;f.state.device.schedule={state:'setup_required'};
   await page.locator('#refresh').click();await page.waitForFunction(()=>document.querySelector('#latitude').matches(':disabled'),{},{timeout:3000});assert.ok(await page.locator('#connection-banner').isHidden());assert.ok(await page.locator('#confirm').isHidden());assert.equal(await page.locator('#latitude').inputValue(),'44.4');assert.ok(await page.locator('#settings-volume').isDisabled());assert.ok(await page.locator('#enabled-asr').isDisabled());assert.ok(await page.locator('#settings-stop').isEnabled());
   await page.evaluate(()=>{window.faultChanges=0;const observer=new MutationObserver(m=>window.faultChanges+=m.length);for(const id of ['volume-feedback','preferences-feedback','prayer-feedback'])observer.observe(document.getElementById(id),{subtree:true,childList:true,characterData:true});});
   const poll=page.waitForResponse(r=>r.url().endsWith('/api/status'));await page.locator('#refresh').click();await (await poll).finished();await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));assert.equal(await page.evaluate(()=>window.faultChanges),0);
   await page.locator('#settings-stop').click();await page.waitForFunction(()=>document.querySelector('#settings-stop').hidden);
   f.state.device={...confirmed,playing:false,revision:confirmed.revision+1};f.state.device.settings.method='north_america';await page.locator('#refresh').click();await page.waitForFunction(()=>!document.querySelector('#latitude').matches(':disabled'));assert.equal(await page.locator('#latitude').inputValue(),'44.4');assert.ok(await page.locator('#confirm').isHidden());await slide(page,'settings-volume',25);await saved(page,'preferences');assert.equal(f.state.device.settings.method,'north_america');assert.equal(f.state.device.settings.latitude,confirmed.settings.latitude);
  }finally{await o.close();}
 });
 test(`${browserName}: unavailable settings during save readback retain edits without another write`,async()=>{
  const f=await fixture(),o=await open(f,browserName),{page}=o;
  try{
   await settings(page);await page.locator('#latitude').fill('44.4');f.state.drop=true;f.state.failRead=true;await slide(page,'settings-volume',25);await page.waitForFunction(()=>document.querySelector('#preferences-feedback').textContent.includes('before another write'));
   const confirmed=structuredClone(f.state.device);delete f.state.device.settings;f.state.device.revision=0;f.state.device.setup='storage_fault';f.state.device.application='storage_fault';f.state.failRead=false;
   await page.locator('#preferences-recovery button').first().click();await page.waitForFunction(()=>document.querySelector('#settings-volume').disabled,{},{timeout:3000});assert.ok(await page.locator('#connection-banner').isHidden());assert.match(await page.locator('#preferences-feedback').textContent(),/storage/i);assert.equal(await page.locator('#settings-volume-value').textContent(),'25%');assert.equal(await page.locator('#latitude').inputValue(),'44.4');assert.equal(f.state.mutations,1);
   f.state.device=confirmed;await page.locator('#refresh').click();await page.waitForFunction(()=>!document.querySelector('#settings-volume').disabled);await page.locator('#preferences-recovery button').first().click();await page.waitForFunction(()=>document.querySelector('#preferences-recovery').hidden);assert.equal(f.state.mutations,1);assert.equal(await page.locator('#latitude').inputValue(),'44.4');
  }finally{await o.close();}
 });
 test(`${browserName}: a preview arriving during prayer storage loss cannot be confirmed`,async()=>{
  const f=await fixture(),o=await open(f,browserName),{page}=o;let release,requested;f.state.previewWait=new Promise(r=>release=r);const started=new Promise(r=>requested=r);f.state.previewRequested=requested;
  try{
   await settings(page);await page.locator('#latitude').fill('44.4');await page.locator('#preview').click();await started;delete f.state.device.settings;f.state.device.revision=0;f.state.device.setup='storage_fault';f.state.device.application='storage_fault';await page.locator('#refresh').click();await page.waitForFunction(()=>document.querySelector('#latitude').matches(':disabled'),{},{timeout:3000});const response=page.waitForResponse(r=>r.url().endsWith('/api/preview'));release();await (await response).finished();await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));assert.ok(await page.locator('#confirm').isHidden());assert.equal(await page.locator('#latitude').inputValue(),'44.4');assert.equal(f.state.mutations,0);
  }finally{release();await o.close();}
 });
 for(const keepPreference of [false,true]){
  test(`${browserName}: Discard cancels an unsent prayer confirmation ${keepPreference?'and keeps a prayer preference':'behind an independent save'}`,async()=>{
   const f=await fixture(),o=await open(f,browserName),{page}=o;let release,requested;const gate=new Promise(r=>release=r),started=new Promise(r=>requested=r);
   try{
    await settings(page);await page.locator('#latitude').fill('44.4');await page.locator('#preview').click();await page.waitForFunction(()=>!document.querySelector('#confirm').hidden);
    await page.route('**/api/time-format',async route=>{if(route.request().method()!=='POST'){await route.continue();return;}requested();await gate;await route.continue();});
    await page.locator('#time-format').selectOption('12');await started;if(keepPreference)await page.locator('#enabled-asr').uncheck();await page.locator('#confirm').click();assert.equal(f.state.mutations,0);assert.ok(await page.locator('#discard').isEnabled());await page.locator('#discard').click();assert.equal(await page.locator('#latitude').inputValue(),'0');release();
    await page.waitForFunction(()=>document.querySelector('#format-feedback').textContent==='Saved to speaker'&&document.querySelector('#preferences-feedback').textContent==='Saved to speaker');await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    assert.equal(f.state.device.settings.latitude,0);assert.equal(f.state.device.settings.enabled.asr,!keepPreference);assert.equal(f.state.mutations,keepPreference?1:0);assert.ok(await page.locator('#confirm').isHidden());assert.equal(await page.locator('#prayer-feedback').textContent(),'Saved prayer settings restored');
   }finally{release();await o.close();}
  });
 }
 test(`${browserName}: Discard waits for a sent prayer save, then restores the confirmed settings`,async()=>{
  const f=await fixture(),o=await open(f,browserName),{page}=o;let release,requested;f.state.writeWait=new Promise(r=>release=r);const started=new Promise(r=>requested=r);f.state.writeRequested=requested;
  try{
   await settings(page);await page.locator('#latitude').fill('44.4');await page.locator('#preview').click();await page.waitForFunction(()=>!document.querySelector('#confirm').hidden);await page.locator('#confirm').click();await started;assert.ok(await page.locator('#discard').isDisabled());
   await page.locator('#latitude').fill('45.2');release();await page.waitForFunction(()=>document.querySelector('#prayer-feedback').textContent.includes('newer edits'));assert.equal(f.state.device.settings.latitude,44.4);assert.equal(await page.locator('#latitude').inputValue(),'45.2');assert.ok(await page.locator('#discard').isEnabled());await page.locator('#discard').click();assert.equal(await page.locator('#latitude').inputValue(),'44.4');assert.equal(f.state.mutations,1);
  }finally{release();await o.close();}
 });
 test(`${browserName}: unconfirmed sent prayer changes require readback before Discard`,async()=>{
  const f=await fixture(),o=await open(f,browserName),{page}=o;
  try{
   await settings(page);await page.locator('#latitude').fill('44.4');await page.locator('#preview').click();await page.waitForFunction(()=>!document.querySelector('#confirm').hidden);f.state.drop=true;f.state.failRead=true;await page.locator('#confirm').click();await page.waitForFunction(()=>document.querySelector('#prayer-feedback').textContent.includes('unconfirmed'));assert.ok(await page.locator('#discard').isDisabled());assert.equal(await page.locator('#latitude').inputValue(),'44.4');
   f.state.failRead=false;await page.locator('#prayer-recovery button').first().click();await page.waitForFunction(()=>document.querySelector('#prayer-feedback').textContent==='Prayer settings saved');assert.equal(f.state.mutations,1);assert.ok(await page.locator('#discard').isHidden());
  }finally{await o.close();}
 });
 test(`${browserName}: Discard invalidates an in-flight timetable preview`,async()=>{
  const f=await fixture(),o=await open(f,browserName),{page}=o;let release,requested;f.state.previewWait=new Promise(r=>release=r);const started=new Promise(r=>requested=r);f.state.previewRequested=requested;
  try{
   await settings(page);await page.locator('#latitude').fill('44.4');await page.locator('#preview').click();await started;await page.locator('#discard').click();const response=page.waitForResponse(r=>r.url().endsWith('/api/preview'));release();await (await response).finished();await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));assert.ok(await page.locator('#confirm').isHidden());assert.equal(await page.locator('#latitude').inputValue(),'0');assert.equal(f.state.mutations,0);
  }finally{release();await o.close();}
 });
 for(const restore of [false,true])for(const readback of [false,true]){
  test(`${browserName}: delayed Stop ${readback?'readback':'response'} retains newer ${restore?'Restore':'Skip'} state`,async()=>{
   const f=await fixture();f.state.device.playing=true;if(restore)f.state.device.skip={day:f.state.device.next.day,prayer:f.state.device.next.prayer};const o=await open(f,browserName),{page}=o;
   let release,requested,stopStarted=false;const gate=new Promise(r=>release=r),started=new Promise(r=>requested=r);
   try{
    if(readback)await page.route('**/api/status',async route=>{if(!stopStarted){await route.continue();return;}const raw=structuredClone(f.state.device);requested();await gate;await route.fulfill({status:200,json:raw});});
    await page.route('**/api/stop',async route=>{f.state.device.playing=false;const raw=structuredClone(f.state.device);stopStarted=true;if(readback){await route.fulfill({status:200,body:'{'});return;}requested();await gate;await route.fulfill({status:200,json:raw});});
     await page.locator('#stop').click();await started;await page.locator('#skip').click();await page.waitForFunction(restore=>document.querySelector('#skip').textContent===(restore?'Skip Asr today':'Restore Asr today')&&!document.querySelector('#skip').disabled,restore);if(readback)assert.ok(await page.locator('#stop').isVisible());release();
    await page.waitForFunction(()=>document.querySelector('#action-feedback').textContent.startsWith('Playback stopped'));assert.equal(await page.locator('#skip').textContent(),restore?'Skip Asr today':'Restore Asr today');assert.equal(await page.locator('#readiness-text').textContent(),restore?'Ready to play':'Athan skipped today');assert.equal(await page.locator('.time-row[aria-current]').count(),1);assert.equal(await page.locator('.time-row[aria-current] small').textContent(),restore?'Athan on':'Skipped');assert.ok(await page.locator('#stop').isHidden());
   }finally{release();await o.close();}
  });
 }
 for(const key of ['settings','time_format','display','lights']){
  test(`${browserName}: delayed Stop retains newer confirmed ${key} preferences`,async()=>{
   const f=await fixture();f.state.device.playing=true;f.state.device.display={schema:1,supported:true,revision:1,brightness_percent:50,application:'applied'};f.state.device.lights={schema:1,supported:true,revision:1,application:'applied',settings:{enabled:true,brightness_percent:20}};const o=await open(f,browserName),{page}=o;
   let release,requested;const gate=new Promise(r=>release=r),started=new Promise(r=>requested=r);
   try{
    await page.route('**/api/stop',async route=>{f.state.device.playing=false;const raw=structuredClone(f.state.device);requested();await gate;await route.fulfill({status:200,json:raw});});
    await page.locator('#stop').click();await started;await settings(page);if(key==='time_format')await page.locator('#time-format').selectOption('12');else await slide(page,{settings:'settings-volume',display:'screen-brightness',lights:'lights-brightness'}[key],35);await saved(page,{settings:'preferences',time_format:'format',display:'screen',lights:'lights'}[key]);release();await page.waitForFunction(()=>document.querySelector('#settings-playback-feedback').textContent==='Playback stopped');assert.ok(await page.locator('#settings-stop').isHidden());
    if(key==='time_format'){assert.equal(await page.locator('#time-format').inputValue(),'12');await page.locator('[data-view="today"]').click();assert.equal(await page.locator('#next-time').textContent(),'3:45 PM');assert.equal(await page.locator('[data-prayer="asr"] dd').textContent(),'3:45 PM');}
    else assert.equal(await page.locator({settings:'#settings-volume-value',display:'#screen-brightness-value',lights:'#lights-brightness-value'}[key]).textContent(),'35%');
   }finally{release();await o.close();}
  });
 }
 test(`${browserName}: delayed Stop retains newer firmware check results`,async()=>{
  const f=await fixture();f.state.device.playing=true;f.state.device.firmware={version:'v0.2.0',state:'current',result:'',error:''};const o=await open(f,browserName),{page}=o;let release,requested;const gate=new Promise(r=>release=r),started=new Promise(r=>requested=r);
  try{
   await page.route('**/api/stop',async route=>{f.state.device.playing=false;const raw=structuredClone(f.state.device);requested();await gate;await route.fulfill({status:200,json:raw});});await page.locator('#stop').click();await started;await settings(page);await page.locator('#firmware-check').click();await page.waitForFunction(()=>document.querySelector('#firmware-status').textContent.includes('available'));release();await page.waitForFunction(()=>document.querySelector('#settings-playback-feedback').textContent==='Playback stopped');assert.match(await page.locator('#firmware-status').textContent(),/available/);assert.ok(await page.locator('#settings-stop').isHidden());
  }finally{release();await o.close();}
 });
 test(`${browserName}: delayed Stop cannot hide a newer authoritative playback observation`,async()=>{
  const f=await fixture();f.state.device.playing=true;const o=await open(f,browserName),{page}=o;let release,requested;const gate=new Promise(r=>release=r),started=new Promise(r=>requested=r);
  try{
   await page.route('**/api/stop',async route=>{f.state.device.playing=false;const raw=structuredClone(f.state.device);requested();await gate;await route.fulfill({status:200,json:raw});});await page.locator('#stop').click();await started;
   f.state.device.playing=true;await page.locator('#skip').click();await page.waitForFunction(()=>document.querySelector('#skip').textContent==='Restore Asr today'&&!document.querySelector('#skip').disabled);release();await page.waitForFunction(()=>document.querySelector('#action-feedback').textContent.includes('waiting for playback')&&!document.querySelector('#stop').disabled);assert.equal(await page.locator('#readiness-text').textContent(),'Playing');assert.ok(await page.locator('#stop').isVisible());
   await page.unroute('**/api/stop');await page.locator('#stop').click();await page.waitForFunction(()=>document.querySelector('#stop').hidden);assert.equal(await page.locator('#skip').textContent(),'Restore Asr today');assert.equal(f.state.device.playing,false);
  }finally{release();await o.close();}
 });
 test(`${browserName}: Stop accepts its newer response after an older preference response arrives`,async()=>{
  const f=await fixture();f.state.device.playing=true;const o=await open(f,browserName),{page}=o;let releaseSave,releaseStop,saving,stopping;const saveGate=new Promise(r=>releaseSave=r),stopGate=new Promise(r=>releaseStop=r),saveStarted=new Promise(r=>saving=r),stopStarted=new Promise(r=>stopping=r);
  try{
   await page.route('**/api/settings',async route=>{const body=route.request().postDataJSON();f.state.device.settings=body.settings;f.state.device.revision++;const raw=structuredClone(f.state.device);saving();await saveGate;await route.fulfill({status:200,json:raw});});
   await page.route('**/api/stop',async route=>{f.state.device.playing=false;const raw=structuredClone(f.state.device);stopping();await stopGate;await route.fulfill({status:200,json:raw});});await slide(page,'volume',35);await saveStarted;await page.locator('#stop').click();await stopStarted;releaseSave();await saved(page,'volume');releaseStop();await page.waitForFunction(()=>document.querySelector('#action-feedback').textContent==='Playback stopped');assert.ok(await page.locator('#stop').isHidden());assert.equal(await page.locator('#volume-value').textContent(),'35%');
  }finally{releaseSave();releaseStop();await o.close();}
 });
 for(const key of ['display','lights']){
  test(`${browserName}: delayed Stop retains ${key} application feedback at the same revision`,async()=>{
   const f=await fixture();f.state.device.playing=true;f.state.device.display={schema:1,supported:true,revision:1,brightness_percent:50,application:'output_unavailable'};f.state.device.lights={schema:1,supported:true,revision:1,application:'output_unavailable',settings:{enabled:true,brightness_percent:20}};
   const o=await open(f,browserName),{page}=o;let release,requested;const gate=new Promise(r=>release=r),started=new Promise(r=>requested=r),group=key==='display'?'screen':'lights';
   try{
    await page.route('**/api/stop',async route=>{f.state.device.playing=false;const raw=structuredClone(f.state.device);requested();await gate;await route.fulfill({status:200,json:raw});});
    await page.route('**/api/'+key,async route=>{if(route.request().method()!=='POST'){await route.continue();return;}f.state.device[key].application='applied';await route.fulfill({status:200,json:structuredClone(f.state.device[key])});});
    await page.locator('#stop').click();await started;await settings(page);await slide(page,key==='display'?'screen-brightness':'lights-brightness',key==='display'?50:20);await page.waitForFunction(group=>document.querySelector('#'+group+'-feedback').textContent==='Saved to speaker',group);assert.equal(f.state.device[key].revision,1);release();await page.waitForFunction(()=>document.querySelector('#settings-playback-feedback').textContent==='Playback stopped');assert.equal(await page.locator('#'+group+'-feedback').textContent(),'Saved to speaker');
   }finally{release();await o.close();}
  });
 }
 test(`${browserName}: an older Stop reply cannot confirm a newer lost Skip outcome`,async()=>{
  const f=await fixture();f.state.device.playing=true;const o=await open(f,browserName),{page}=o;let release,requested;const gate=new Promise(r=>release=r),started=new Promise(r=>requested=r);
  try{
   await page.route('**/api/stop',async route=>{f.state.device.playing=false;const raw=structuredClone(f.state.device);requested();await gate;await route.fulfill({status:200,json:raw});});await page.locator('#stop').click();await started;f.state.actionDrop=true;f.state.failRead=true;await page.locator('#skip').click();await page.waitForFunction(()=>document.querySelector('#action-feedback').textContent.includes('unconfirmed'));release();await page.waitForFunction(()=>document.querySelector('#settings-playback-feedback').textContent.includes('Stop unconfirmed'));
   assert.ok(await page.locator('#skip').isDisabled());assert.ok(await page.locator('#connection-banner').isVisible());assert.match(await page.locator('#action-feedback').textContent(),/Skip state unconfirmed/);assert.deepEqual(f.state.device.skip,{day:f.state.device.next.day,prayer:f.state.device.next.prayer});
   f.state.failRead=false;await refresh(page);await page.waitForFunction(()=>document.querySelector('#skip').textContent==='Restore Asr today'&&!document.querySelector('#skip').disabled);assert.equal(await page.locator('#readiness-text').textContent(),'Athan skipped today');assert.equal(f.state.posts.filter(p=>p.url==='/api/skip').length,1);
  }finally{release();await o.close();}
 });
 test(`${browserName}: later optional storage faults retain confirmed values and stay quiet until recovery`,async()=>{
  const f=await fixture();f.state.device.display={schema:1,supported:true,revision:3,brightness_percent:50,application:'applied'};f.state.device.lights={schema:1,supported:true,revision:3,application:'applied',settings:{enabled:true,brightness_percent:20}};f.state.device.time_format={schema:1,revision:3,hours:12,application:'applied'};const confirmed=structuredClone(f.state.device),o=await open(f,browserName),{page}=o;
  try{
   await settings(page);f.state.device.display={schema:1,supported:true,revision:0,brightness_percent:75,application:'storage_fault'};f.state.device.lights={schema:1,supported:true,revision:0,application:'storage_fault'};f.state.device.time_format={schema:1,revision:0,hours:24,application:'storage_fault'};await page.locator('#refresh').click();await page.waitForFunction(()=>['screen-brightness','lights-enabled','lights-brightness','time-format'].every(id=>document.getElementById(id).disabled),{},{timeout:3000});
   for(const group of ['screen','lights','format'])assert.match(await page.locator('#'+group+'-feedback').textContent(),/storage/i);assert.equal(await page.locator('#screen-brightness-value').textContent(),'50%');assert.equal(await page.locator('#lights-brightness-value').textContent(),'20%');assert.equal(await page.locator('#time-format').inputValue(),'12');assert.ok(await page.locator('#connection-banner').isHidden());
   await page.evaluate(()=>{window.optionalFaultChanges=0;const observer=new MutationObserver(m=>window.optionalFaultChanges+=m.length);for(const id of ['screen-feedback','lights-feedback','format-feedback'])observer.observe(document.getElementById(id),{subtree:true,childList:true,characterData:true});});const response=page.waitForResponse(r=>r.url().endsWith('/api/status'));await page.locator('#refresh').click();await (await response).finished();await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));assert.equal(await page.evaluate(()=>window.optionalFaultChanges),0);
   await page.locator('[data-view="today"]').click();assert.equal(await page.locator('#next-time').textContent(),'3:45 PM');await settings(page);f.state.device=confirmed;await page.locator('#refresh').click();await page.waitForFunction(()=>!document.getElementById('time-format').disabled);for(const id of ['screen-brightness','lights-enabled','lights-brightness'])assert.ok(await page.locator('#'+id).isEnabled());for(const group of ['screen','lights','format'])assert.equal(await page.locator('#'+group+'-feedback').textContent(),'Saved to speaker');assert.equal(f.state.posts.length,0);
  }finally{await o.close();}
 });
 test(`${browserName}: initially unreadable optional stores do not substitute fallback preferences`,async()=>{
  const f=await fixture();f.state.device.playing=true;f.state.device.display={schema:1,supported:true,revision:0,brightness_percent:75,application:'storage_fault'};f.state.device.lights={schema:1,supported:true,revision:0,application:'storage_fault'};f.state.device.time_format={schema:1,revision:0,hours:24,application:'storage_fault'};const o=await open(f,browserName),{page}=o;
  try{
   await settings(page);for(const id of ['screen-brightness','lights-enabled','lights-brightness','time-format'])assert.ok(await page.locator('#'+id).isDisabled());assert.equal(await page.locator('#screen-brightness-value').textContent(),'—');assert.equal(await page.locator('#lights-brightness-value').textContent(),'—');assert.equal(await page.locator('#time-format').inputValue(),'');assert.equal(await page.locator('#lights-enabled').evaluate(el=>el.indeterminate),true);for(const group of ['screen','lights','format'])assert.match(await page.locator('#'+group+'-feedback').textContent(),/storage/i);
   await slide(page,'settings-volume',35);await saved(page,'preferences');assert.equal(f.state.device.settings.volume,35);await page.locator('#settings-stop').click();await page.waitForFunction(()=>document.getElementById('settings-stop').hidden);assert.equal(f.state.device.playing,false);assert.ok(await page.locator('#connection-banner').isHidden());
  }finally{await o.close();}
 });
 for(const key of ['display','lights','time_format']){
  test(`${browserName}: ${key} storage fault during save readback retains edits and gates recovery`,async()=>{
   const f=await fixture();f.state.device.display={schema:1,supported:true,revision:3,brightness_percent:50,application:'applied'};f.state.device.lights={schema:1,supported:true,revision:3,application:'applied',settings:{enabled:true,brightness_percent:20}};f.state.device.time_format={schema:1,revision:3,hours:12,application:'applied'};const confirmed=structuredClone(f.state.device[key]),o=await open(f,browserName),{page}=o,path=key==='time_format'?'time-format':key,group={display:'screen',lights:'lights',time_format:'format'}[key],id={display:'screen-brightness',lights:'lights-brightness',time_format:'time-format'}[key];let attempts=0;
   try{
    await settings(page);await page.route('**/api/'+path,async route=>{if(route.request().method()!=='POST'){await route.continue();return;}attempts++;f.state.device[key]=key==='display'?{schema:1,supported:true,revision:0,brightness_percent:75,application:'storage_fault'}:key==='lights'?{schema:1,supported:true,revision:0,application:'storage_fault'}:{schema:1,revision:0,hours:24,application:'storage_fault'};await route.fulfill({status:503,json:{error:'Storage is unavailable'}});});
    if(key==='time_format')await page.locator('#time-format').selectOption('24');else await slide(page,id,35);await page.waitForFunction(group=>document.getElementById(group+'-feedback').textContent.includes('storage'),group,{timeout:3000});assert.ok(await page.locator('#'+id).isDisabled());assert.equal(await page.locator(key==='time_format'?'#time-format':'#'+id+'-value')[key==='time_format'?'inputValue':'textContent'](),key==='time_format'?'24':'35%');assert.ok(await page.locator('#'+group+'-recovery button').first().isDisabled());
    const response=page.waitForResponse(r=>r.url().endsWith('/api/status'));await page.locator('#refresh').click();await (await response).finished();await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));assert.equal(attempts,1);assert.ok(await page.locator('#'+id).isDisabled());
    f.state.device[key]=confirmed;await page.unroute('**/api/'+path);await page.locator('#refresh').click();await page.waitForFunction(id=>!document.getElementById(id).disabled,id);await page.locator('#'+group+'-recovery button').first().click();await page.waitForFunction(group=>document.getElementById(group+'-feedback').textContent==='Saved to speaker',group);assert.equal(key==='time_format'?f.state.device[key].hours:key==='lights'?f.state.device[key].settings.brightness_percent:f.state.device[key].brightness_percent,key==='time_format'?24:35);assert.equal(f.state.posts.filter(p=>p.url==='/api/'+path).length,1);
   }finally{await o.close();}
  });
 }
 for(const fault of [false,true]){
  test(`${browserName}: a ${fault?'faulted':'conflicted'} queued Skip allows independent saves and waits for recovery`,async()=>{
   const f=await fixture();f.state.device.display={schema:1,supported:true,revision:3,brightness_percent:50,application:'applied'};f.state.device.lights={schema:1,supported:true,revision:3,application:'applied',settings:{enabled:true,brightness_percent:20}};const confirmed=structuredClone(f.state.device),o=await open(f,browserName),{page}=o;let release,requested;const gate=new Promise(r=>release=r),started=new Promise(r=>requested=r);
   try{
    await settings(page);await page.locator('#latitude').fill('44.4');await page.locator('[data-view="today"]').click();await page.route('**/api/settings',async route=>{requested();await gate;await route.fulfill({status:fault?503:409,json:{error:fault?'Storage is unavailable':'Settings changed on another client'}});});await slide(page,'volume',40);await started;await page.locator('#skip').click();
    if(fault){delete f.state.device.settings;f.state.device.revision=0;f.state.device.setup='storage_fault';f.state.device.application='storage_fault';f.state.device.automatic_ready=false;}else{f.state.device.revision++;f.state.device.settings.longitude=44;}release();await page.waitForFunction(fault=>document.getElementById('volume-feedback').textContent.includes(fault?'storage':'another client'),fault);await settings(page);
    await page.locator('#time-format').selectOption('12');await saved(page,'format');await slide(page,'screen-brightness',35);await saved(page,'screen');await slide(page,'lights-brightness',40);await saved(page,'lights');assert.equal(f.state.device.time_format.hours,12);assert.equal(f.state.device.display.brightness_percent,35);assert.equal(f.state.device.lights.settings.brightness_percent,40);assert.equal(f.state.posts.filter(p=>p.url==='/api/skip').length,0);assert.equal(await page.locator('#settings-volume-value').textContent(),'40%');assert.equal(await page.locator('#latitude').inputValue(),'44.4');
    if(fault){const healthy={...confirmed,time_format:f.state.device.time_format,display:f.state.device.display,lights:f.state.device.lights};f.state.device=healthy;await page.locator('#refresh').click();await page.waitForFunction(()=>!document.getElementById('settings-volume').disabled);}await page.unroute('**/api/settings');await page.locator('#preferences-recovery button').nth(1).click();await page.waitForFunction(()=>document.getElementById('skip').textContent==='Restore Asr today'&&!document.getElementById('skip').disabled);assert.equal(f.state.posts.filter(p=>p.url==='/api/skip').length,1);assert.equal(f.state.mutations,0);assert.equal(await page.locator('#latitude').inputValue(),'44.4');
   }finally{release();await o.close();}
  });
 }
 test(`${browserName}: an older Stop snapshot with optional faults preserves newer healthy preferences`,async()=>{
  const f=await fixture();f.state.device.playing=true;f.state.device.display={schema:1,supported:true,revision:3,brightness_percent:50,application:'applied'};f.state.device.lights={schema:1,supported:true,revision:3,application:'applied',settings:{enabled:true,brightness_percent:20}};const o=await open(f,browserName),{page}=o;let release,requested;const gate=new Promise(r=>release=r),started=new Promise(r=>requested=r);
  try{
   await page.route('**/api/stop',async route=>{f.state.device.playing=false;const raw=structuredClone(f.state.device);raw.display={schema:1,supported:true,revision:0,brightness_percent:75,application:'storage_fault'};raw.lights={schema:1,supported:true,revision:0,application:'storage_fault'};raw.time_format={schema:1,revision:0,hours:24,application:'storage_fault'};requested();await gate;await route.fulfill({status:200,json:raw});});await page.locator('#stop').click();await started;await settings(page);await page.locator('#time-format').selectOption('12');await saved(page,'format');await slide(page,'screen-brightness',35);await saved(page,'screen');await slide(page,'lights-brightness',40);await saved(page,'lights');release();await page.waitForFunction(()=>document.getElementById('settings-playback-feedback').textContent==='Playback stopped');
   for(const id of ['screen-brightness','lights-enabled','lights-brightness','time-format'])assert.ok(await page.locator('#'+id).isEnabled());for(const group of ['screen','lights','format'])assert.equal(await page.locator('#'+group+'-feedback').textContent(),'Saved to speaker');assert.equal(await page.locator('#time-format').inputValue(),'12');assert.equal(await page.locator('#screen-brightness-value').textContent(),'35%');assert.equal(await page.locator('#lights-brightness-value').textContent(),'40%');
  }finally{release();await o.close();}
 });
 for(const key of ['display','lights','time_format']){
  test(`${browserName}: an older ${key} save reply cannot hide a newer storage fault`,async()=>{
   const f=await fixture();f.state.device.playing=true;f.state.device.display={schema:1,supported:true,revision:3,brightness_percent:50,application:'applied'};f.state.device.lights={schema:1,supported:true,revision:3,application:'applied',settings:{enabled:true,brightness_percent:20}};f.state.device.time_format={schema:1,revision:3,hours:12,application:'applied'};const o=await open(f,browserName),{page}=o,path=key==='time_format'?'time-format':key,group={display:'screen',lights:'lights',time_format:'format'}[key],id={display:'screen-brightness',lights:'lights-brightness',time_format:'time-format'}[key];let release,requested;const gate=new Promise(r=>release=r),started=new Promise(r=>requested=r);let attempts=0;
   try{
    await settings(page);await page.route('**/api/'+path,async route=>{if(route.request().method()!=='POST'){await route.continue();return;}attempts++;const raw={...structuredClone(f.state.device[key]),revision:4};if(key==='time_format')raw.hours=24;else if(key==='lights')raw.settings.brightness_percent=35;else raw.brightness_percent=35;requested();await gate;await route.fulfill({status:200,json:raw});});if(key==='time_format')await page.locator('#time-format').selectOption('24');else await slide(page,id,35);await started;
    f.state.device[key]=key==='display'?{schema:1,supported:true,revision:0,brightness_percent:75,application:'storage_fault'}:key==='lights'?{schema:1,supported:true,revision:0,application:'storage_fault'}:{schema:1,revision:0,hours:24,application:'storage_fault'};await page.locator('#settings-stop').click();await page.waitForFunction(()=>document.getElementById('settings-stop').hidden);const readback=page.waitForResponse(r=>r.url().endsWith('/api/'+path)&&r.request().method()==='GET',{timeout:3000});release();await (await readback).finished();await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
    assert.ok(await page.locator('#'+id).isDisabled());assert.match(await page.locator('#'+group+'-feedback').textContent(),/storage/i);assert.equal(await page.locator(key==='time_format'?'#time-format':'#'+id+'-value')[key==='time_format'?'inputValue':'textContent'](),key==='time_format'?'24':'35%');assert.ok(await page.locator('#'+group+'-recovery button').first().isDisabled());assert.equal(attempts,1);assert.ok(await page.locator('#connection-banner').isHidden());assert.equal(f.state.device.playing,false);
   }finally{release();await o.close();}
  });
 }
 test(`${browserName}: an older complete settings reply cannot clear newer optional storage faults`,async()=>{
  const f=await fixture();f.state.device.playing=true;f.state.device.display={schema:1,supported:true,revision:3,brightness_percent:50,application:'applied'};f.state.device.lights={schema:1,supported:true,revision:3,application:'applied',settings:{enabled:true,brightness_percent:20}};f.state.device.time_format={schema:1,revision:3,hours:12,application:'applied'};const o=await open(f,browserName),{page}=o;let release,requested;const gate=new Promise(r=>release=r),started=new Promise(r=>requested=r);
  try{
   await page.route('**/api/settings',async route=>{f.state.device.settings=route.request().postDataJSON().settings;f.state.device.revision++;const raw=structuredClone(f.state.device);requested();await gate;await route.fulfill({status:200,json:raw});});await slide(page,'volume',35);await started;
   f.state.device.display={schema:1,supported:true,revision:0,brightness_percent:75,application:'storage_fault'};f.state.device.lights={schema:1,supported:true,revision:0,application:'storage_fault'};f.state.device.time_format={schema:1,revision:0,hours:24,application:'storage_fault'};await page.locator('#stop').click();await page.waitForFunction(()=>document.getElementById('stop').hidden);release();await saved(page,'volume');await settings(page);
   for(const id of ['screen-brightness','lights-enabled','lights-brightness','time-format'])assert.ok(await page.locator('#'+id).isDisabled());for(const group of ['screen','lights','format'])assert.match(await page.locator('#'+group+'-feedback').textContent(),/storage/i);assert.equal(await page.locator('#time-format').inputValue(),'12');assert.equal(await page.locator('#settings-volume-value').textContent(),'35%');assert.ok(await page.locator('#settings-volume').isEnabled());assert.equal(f.state.device.playing,false);
  }finally{release();await o.close();}
 });
 for(const missing of [false,true]){
  test(`${browserName}: an older prayer save reply cannot clear newer ${missing?'unreadable':'faulted'} storage`,async()=>{
   const f=await fixture();f.state.device.playing=true;const o=await open(f,browserName),{page}=o;let release,requested,committed;const gate=new Promise(r=>release=r),started=new Promise(r=>requested=r);let attempts=0;
   try{
    await page.route('**/api/settings',async route=>{attempts++;f.state.device.settings=route.request().postDataJSON().settings;f.state.device.revision++;committed=structuredClone(f.state.device);requested();await gate;await route.fulfill({status:200,json:committed});});await slide(page,'volume',35);await started;
    f.state.device.application='storage_fault';f.state.device.automatic_ready=false;if(missing){delete f.state.device.settings;f.state.device.revision=0;f.state.device.setup='storage_fault';f.state.device.schedule={state:'setup_required'};}await page.locator('#stop').click();await page.waitForFunction(()=>document.getElementById('stop').hidden);release();await requestsFinished(page);await page.waitForFunction(()=>document.getElementById('volume').disabled&&/storage/i.test(document.getElementById('volume-feedback').textContent));
    assert.ok(await page.locator('#volume').isDisabled());assert.match(await page.locator('#volume-feedback').textContent(),/storage/i);assert.equal(await page.locator('#volume-value').textContent(),'35%');assert.ok(await page.locator('#connection-banner').isHidden());await settings(page);assert.ok(await page.locator('#enabled-asr').isDisabled());assert.ok(await page.locator('#preview').isDisabled());await page.locator('#time-format').selectOption('12');await saved(page,'format');assert.equal(attempts,1);
    f.state.device={...committed,playing:false,time_format:f.state.device.time_format};await page.locator('#refresh').click();await page.waitForFunction(()=>!document.getElementById('settings-volume').disabled);await page.locator('#preferences-recovery button').first().click();await page.waitForFunction(()=>document.getElementById('preferences-recovery').hidden);assert.equal(attempts,1);assert.equal(await page.locator('#settings-volume-value').textContent(),'35%');
   }finally{release();await o.close();}
  });
 }
 for(const prayerDraft of [false,true]){
  test(`${browserName}: an older prayer ${prayerDraft?'confirmation':'preference'} readback retains edits after a newer storage fault`,async()=>{
   const f=await fixture();f.state.device.playing=true;const o=await open(f,browserName),{page}=o;let release,requested,committed;const gate=new Promise(r=>release=r),started=new Promise(r=>requested=r);let attempts=0,reads=0;
   try{
    await settings(page);await page.route('**/api/settings',async route=>{attempts++;f.state.device.settings=route.request().postDataJSON().settings;f.state.device.revision++;committed=structuredClone(f.state.device);await route.fulfill({status:200,contentType:'application/json',body:'{'});});await page.route('**/api/status',async route=>{if(++reads!==1){await route.continue();return;}const raw=structuredClone(f.state.device);requested();await gate;await route.fulfill({status:200,json:raw});});
    if(prayerDraft){await page.locator('#latitude').fill('44.4');await page.locator('#preview').click();await page.waitForFunction(()=>!document.getElementById('confirm').hidden);await page.locator('#confirm').click();}else await slide(page,'settings-volume',35);await started;
    f.state.device.application='storage_fault';f.state.device.automatic_ready=false;await page.locator('#settings-stop').click();await page.waitForFunction(()=>document.getElementById('settings-stop').hidden);release();await requestsFinished(page);await page.waitForFunction(()=>document.getElementById('settings-volume').disabled&&/storage/i.test(document.getElementById('preferences-feedback').textContent));assert.ok(await page.locator('#connection-banner').isHidden());assert.ok(await page.locator('#settings-volume').isDisabled());assert.match(await page.locator('#preferences-feedback').textContent(),/storage/i);assert.ok(await page.locator('#confirm').isHidden());
    if(prayerDraft){assert.equal(await page.locator('#latitude').inputValue(),'44.4');assert.ok(await page.locator('#discard').isDisabled());}else assert.equal(await page.locator('#settings-volume-value').textContent(),'35%');await page.locator('#time-format').selectOption('12');await saved(page,'format');assert.equal(attempts,1);
    f.state.device={...committed,playing:false,time_format:f.state.device.time_format};await page.locator('#refresh').click();await page.waitForFunction(()=>!document.getElementById('settings-volume').disabled);await page.locator('#preferences-recovery button').first().click();await page.waitForFunction(()=>document.getElementById('preferences-recovery').hidden);assert.equal(attempts,1);if(prayerDraft){assert.equal(await page.locator('#prayer-feedback').textContent(),'Prayer settings saved');assert.equal(await page.locator('#latitude').inputValue(),'44.4');}
   }finally{release();await o.close();}
  });
 }
 test(`${browserName}: an older Skip reply retains newer prayer storage and Stop observations`,async()=>{
  const f=await fixture();f.state.device.playing=true;const o=await open(f,browserName),{page}=o;let release,requested;const gate=new Promise(r=>release=r),started=new Promise(r=>requested=r);
  try{
   await page.route('**/api/skip',async route=>{const occurrence=route.request().postDataJSON().occurrence;f.state.device.skip={day:occurrence.day,prayer:occurrence.prayer};const raw=structuredClone(f.state.device);requested();await gate;await route.fulfill({status:200,json:raw});});await page.locator('#skip').click();await started;f.state.device.application='storage_fault';f.state.device.automatic_ready=false;await page.locator('#stop').click();await page.waitForFunction(()=>document.getElementById('stop').hidden);release();await requestsFinished(page);await page.waitForFunction(()=>document.getElementById('volume').disabled&&/storage/i.test(document.getElementById('volume-feedback').textContent));assert.ok(await page.locator('#volume').isDisabled());assert.match(await page.locator('#volume-feedback').textContent(),/storage/i);assert.ok(await page.locator('#connection-banner').isHidden());assert.ok(await page.locator('#stop').isHidden());assert.equal(f.state.device.playing,false);
  }finally{release();await o.close();}
 });
 for(const restore of [false,true])for(const readback of [false,true]){
  test(`${browserName}: an older ${restore?'Restore':'Skip'} ${readback?'readback':'reply'} keeps the newer prayer occurrence`,async()=>{
   const f=await fixture();f.state.device.playing=true;if(restore)f.state.device.skip={day:f.state.device.next.day,prayer:f.state.device.next.prayer};const o=await open(f,browserName),{page}=o;let release,requested;const gate=new Promise(r=>release=r),started=new Promise(r=>requested=r),path=restore?'cancel-skip':'skip';let reads=0,stopping=false;const stopRead=deferred(),stopReadStarted=deferred();
   try{
    await page.route('**/api/'+path,async route=>{if(restore)delete f.state.device.skip;else f.state.device.skip={day:f.state.device.next.day,prayer:f.state.device.next.prayer};if(readback){await route.fulfill({status:200,contentType:'application/json',body:'{'});return;}const raw=structuredClone(f.state.device);requested();await gate;await route.fulfill({status:200,json:raw});});await page.route('**/api/status',async route=>{
     if(readback&&++reads===1){const raw=structuredClone(f.state.device);requested();await gate;await route.fulfill({status:200,json:raw});return;}
     if(stopping){stopReadStarted.resolve();await stopRead.promise;}await route.continue();
    });await page.locator('#skip').click();await started;
    const next=f.state.device.schedule.times[4];f.state.device.next={day:20721,prayer:3,name:'Maghrib',local:next.local,utc:next.utc};delete f.state.device.skip;stopping=true;await page.locator('#stop').click();await requestStarted(stopReadStarted);await page.waitForFunction(()=>document.getElementById('next-name').textContent==='Maghrib');assert.ok(await page.locator('#stop').isVisible());stopRead.resolve();await page.waitForFunction(()=>document.getElementById('stop').hidden);release();await page.waitForFunction(()=>!actionBusy,{},{timeout:3000});assert.equal(await page.locator('#next-name').textContent(),'Maghrib');assert.equal(await page.locator('#next-time').textContent(),'18:20');assert.equal(await page.locator('#skip').textContent(),'Skip Maghrib today');assert.match(await page.locator('#action-feedback').textContent(),/current prayer/);assert.equal(await page.locator('[aria-current="time"]').count(),1);assert.equal(await page.locator('[aria-current="time"]').getAttribute('data-prayer'),'maghrib');assert.equal(await page.locator('#readiness-text').textContent(),'Ready to play');assert.ok(await page.locator('#stop').isHidden());
   }finally{release();stopRead.resolve();await o.close();}
  });
 }
 for(const waiting of [false,true]){
  test(`${browserName}: an older Skip reply retains newer ${waiting?'waiting clock':'paused volume'} readiness`,async()=>{
   const f=await fixture();f.state.device.playing=true;const o=await open(f,browserName),{page}=o;let release,requested;const gate=new Promise(r=>release=r),started=new Promise(r=>requested=r);
   try{
    await page.route('**/api/skip',async route=>{f.state.device.skip={day:f.state.device.next.day,prayer:f.state.device.next.prayer};const raw=structuredClone(f.state.device);requested();await gate;await route.fulfill({status:200,json:raw});});await page.locator('#skip').click();await started;delete f.state.device.skip;f.state.device.automatic_ready=false;if(waiting){f.state.device.clock_ready=false;delete f.state.device.next;delete f.state.device.local_date;f.state.device.schedule={state:'waiting_for_time'};}else f.state.device.application='volume_failed';await page.locator('#stop').click();await page.waitForFunction(()=>document.getElementById('stop').hidden);release();await page.waitForFunction(()=>!actionBusy,{},{timeout:3000});assert.equal(await page.locator('#readiness-text').textContent(),waiting?'Waiting for time':'Automatic playback paused');assert.ok(await page.locator('#connection-banner').isHidden());if(waiting){assert.equal(await page.locator('#next-name').textContent(),'—');assert.equal(await page.locator('[aria-current="time"]').count(),0);assert.ok(await page.locator('#device-date').isHidden());assert.ok(await page.locator('#skip').isDisabled());}else assert.equal(await page.locator('#skip').textContent(),'Skip Asr today');
   }finally{release();await o.close();}
  });
 }
 test(`${browserName}: an older settings acknowledgment saves preferences while retaining the newer timetable and date`,async()=>{
  const f=await fixture();f.state.device.playing=true;const o=await open(f,browserName),{page}=o;let release,requested;const gate=new Promise(r=>release=r),started=new Promise(r=>requested=r);let attempts=0;
  try{
   await page.route('**/api/settings',async route=>{attempts++;f.state.device.settings=route.request().postDataJSON().settings;f.state.device.revision++;const raw=structuredClone(f.state.device);requested();await gate;await route.fulfill({status:200,json:raw});});await slide(page,'volume',35);await started;f.state.device.local_date='2026-09-26';for(const time of f.state.device.schedule.times){time.local=time.local.replace('2026-09-25','2026-09-26');time.utc+=86400;}const next=f.state.device.schedule.times[0];f.state.device.next={day:20722,prayer:0,name:'Fajr',local:next.local,utc:next.utc};await page.locator('#stop').click();await page.waitForFunction(()=>document.getElementById('next-name').textContent==='Fajr');const date=await page.locator('#device-date').textContent();release();await saved(page,'volume');assert.equal(await page.locator('#next-name').textContent(),'Fajr');assert.equal(await page.locator('#next-time').textContent(),'05:30');assert.equal(await page.locator('#skip').textContent(),'Skip Fajr today');assert.equal(await page.locator('[aria-current="time"]').getAttribute('data-prayer'),'fajr');assert.equal(await page.locator('#device-date').textContent(),date);assert.equal(await page.locator('#volume-value').textContent(),'35%');assert.equal(attempts,1);
  }finally{release();await o.close();}
 });
 for(const key of ['display','lights','time_format'])for(const recoveryRead of [false,true]){
  test(`${browserName}: stale ${key} ${recoveryRead?'recovery':'save'} readback preserves connection and active Stop`,async()=>{
   const f=await fixture();f.state.device.playing=true;f.state.stopStillPlaying=true;f.state.device.display={schema:1,supported:true,revision:3,brightness_percent:50,application:'applied'};f.state.device.lights={schema:1,supported:true,revision:3,application:'applied',settings:{enabled:true,brightness_percent:20}};f.state.device.time_format={schema:1,revision:3,hours:24,application:'applied'};const o=await open(f,browserName),{page}=o,path=key==='time_format'?'time-format':key,group={display:'screen',lights:'lights',time_format:'format'}[key],id={display:'screen-brightness',lights:'lights-brightness',time_format:'time-format'}[key];let release,requested,committed;const gate=new Promise(r=>release=r),started=new Promise(r=>requested=r);let attempts=0,reads=0;
   try{
    await settings(page);await page.route('**/api/'+path,async route=>{if(route.request().method()==='POST'){attempts++;const store=f.state.device[key];if(key==='time_format')store.hours=12;else if(key==='lights')store.settings.brightness_percent=35;else store.brightness_percent=35;store.revision++;committed=structuredClone(store);await route.fulfill({status:200,contentType:'application/json',body:'{'});return;}reads++;if(recoveryRead&&reads===1){await route.fulfill({status:503,json:{error:'Read unavailable'}});return;}if(reads!==(recoveryRead?2:1)){await route.continue();return;}const raw=structuredClone(f.state.device[key]);requested();await gate;await route.fulfill({status:200,json:raw});});if(key==='time_format')await page.locator('#time-format').selectOption('12');else await slide(page,id,35);
    if(recoveryRead){await page.waitForFunction(group=>document.getElementById(group+'-feedback').textContent.includes('before another write'),group);await page.locator('#refresh').click();await page.waitForFunction(()=>document.getElementById('connection-banner').hidden);await page.locator('#'+group+'-recovery button').first().click();}await started;f.state.device[key]=key==='display'?{schema:1,supported:true,revision:0,brightness_percent:75,application:'storage_fault'}:key==='lights'?{schema:1,supported:true,revision:0,application:'storage_fault'}:{schema:1,revision:0,hours:24,application:'storage_fault'};await page.locator('#settings-stop').click();await page.waitForFunction(()=>document.getElementById('settings-playback-feedback').textContent.includes('waiting for playback'));await page.evaluate(()=>{window.staleConnectionLosses=0;const banner=document.getElementById('connection-banner');new MutationObserver(()=>{if(!banner.hidden)window.staleConnectionLosses++;}).observe(banner,{attributes:true,attributeFilter:['hidden']});});release();await requestsFinished(page);await page.locator('#'+group+'-recovery').waitFor({state:'visible'});assert.ok(await page.locator('#connection-banner').isHidden());assert.equal(await page.evaluate(()=>window.staleConnectionLosses),0);assert.ok(await page.locator('#settings-stop').isEnabled());assert.ok(await page.locator('#'+id).isDisabled());assert.match(await page.locator('#'+group+'-feedback').textContent(),/storage/i);assert.equal(await page.locator(key==='time_format'?'#time-format':'#'+id+'-value')[key==='time_format'?'inputValue':'textContent'](),key==='time_format'?'12':'35%');assert.equal(attempts,1);
    await slide(page,'settings-volume',45);await saved(page,'preferences');assert.equal(f.state.device.settings.volume,45);f.state.device[key]=committed;await page.locator('#refresh').click();await page.waitForFunction(id=>!document.getElementById(id).disabled,id);await page.locator('#'+group+'-recovery button').first().click();await page.waitForFunction(group=>document.getElementById(group+'-recovery').hidden,group);assert.equal(attempts,1);f.state.stopStillPlaying=false;await page.locator('#settings-stop').click();await page.waitForFunction(()=>document.getElementById('settings-stop').hidden);assert.equal(f.state.device.playing,false);
   }finally{release();await o.close();}
  });
 }
 for(const key of ['settings','display','lights','time_format'])for(const mode of ['reply-use-saved','reply-retry','readback']){
  test(`${browserName}: a stale healthy ${key} ${mode} acknowledgment retains newer preferences and user edits`,async()=>{
   const f=await fixture();f.state.device.playing=true;f.state.stopStillPlaying=true;f.state.device.display={schema:1,supported:true,revision:1,brightness_percent:50,application:'applied'};f.state.device.lights={schema:1,supported:true,revision:1,application:'applied',settings:{enabled:true,brightness_percent:20}};const o=await open(f,browserName),{page}=o,path=key==='time_format'?'time-format':key,group={settings:'preferences',display:'screen',lights:'lights',time_format:'format'}[key],id={settings:'settings-volume',display:'screen-brightness',lights:'lights-brightness',time_format:'time-format'}[key];let release,requested;const gate=new Promise(r=>release=r),started=new Promise(r=>requested=r),bodies=[];let reads=0;
   try{
    await settings(page);if(key==='settings'){await page.locator('#latitude').fill('44.4');await page.locator('#preview').click();await page.waitForFunction(()=>!document.getElementById('confirm').hidden);}const intercept=async route=>{const store=key==='settings'?f.state.device:f.state.device[key];if(route.request().method()==='POST'){const body=route.request().postDataJSON();assert.equal(body.expected_revision,store.revision);bodies.push(body);if(key==='settings'||key==='lights')store.settings=body.settings;else if(key==='time_format')store.hours=body.hours;else store.brightness_percent=body.brightness_percent;store.revision++;const raw=structuredClone(store);if(bodies.length>1){await route.fulfill({status:200,json:raw});return;}if(mode==='readback'){await route.fulfill({status:200,contentType:'application/json',body:'{'});return;}requested();await gate;await route.fulfill({status:200,json:raw});return;}if(mode==='readback'&&++reads===1){const raw=structuredClone(store);requested();await gate;await route.fulfill({status:200,json:raw});return;}await route.continue();};await page.route('**/api/'+path,intercept);if(key==='settings'&&mode==='readback')await page.route('**/api/status',intercept);if(key==='time_format')await page.locator('#time-format').selectOption('12');else await slide(page,id,35);await started;
    const store=key==='settings'?f.state.device:f.state.device[key];store.revision++;if(key==='settings'){store.settings.volume=90;store.settings.latitude=45.123456789;store.settings.method='north_america';}else if(key==='lights')store.settings.brightness_percent=80;else if(key==='time_format')store.hours=24;else store.brightness_percent=80;await page.locator('#settings-stop').click();await page.waitForFunction(()=>document.getElementById('settings-playback-feedback').textContent.includes('waiting for playback'));release();await requestsFinished(page);await page.waitForFunction(group=>/another client|unconfirmed/i.test(document.getElementById(group+'-feedback').textContent),group);
    assert.ok(await page.locator('#connection-banner').isHidden());assert.ok(await page.locator('#settings-stop').isEnabled());assert.equal(await page.locator(key==='time_format'?'#time-format':'#'+id+'-value')[key==='time_format'?'inputValue':'textContent'](),key==='time_format'?'12':'35%');assert.match(await page.locator('#'+group+'-feedback').textContent(),/another client|unconfirmed/i);assert.equal(bodies.length,1);if(key==='time_format')assert.equal(await page.locator('#next-time').textContent(),'15:45');if(key==='settings'){assert.equal(await page.locator('#latitude').inputValue(),'44.4');assert.ok(await page.locator('#confirm').isHidden());}
    if(mode==='readback'){await page.locator('#'+group+'-recovery button').first().click();await page.waitForFunction(group=>document.getElementById(group+'-recovery').textContent.includes('Use saved values'),group);}if(mode==='reply-retry'){await page.locator('#'+group+'-recovery button').first().click();await page.waitForFunction(group=>document.getElementById(group+'-feedback').textContent==='Saved to speaker'&&document.getElementById(group+'-recovery').hidden,group);assert.equal(bodies.length,2);assert.equal(bodies[1].expected_revision,3);}else{await page.locator('#'+group+'-recovery button').last().click();await page.waitForFunction(group=>document.getElementById(group+'-recovery').hidden,group);assert.equal(bodies.length,1);assert.equal(await page.locator(key==='time_format'?'#time-format':'#'+id+'-value')[key==='time_format'?'inputValue':'textContent'](),key==='time_format'?'24':key==='settings'?'90%':'80%');}if(key==='settings'){assert.equal(f.state.device.settings.latitude,45.123456789);assert.equal(f.state.device.settings.method,'north_america');assert.equal(await page.locator('#latitude').inputValue(),'44.4');}f.state.stopStillPlaying=false;await page.locator('#settings-stop').click();await page.waitForFunction(()=>document.getElementById('settings-stop').hidden);
   }finally{release();await o.close();}
  });
 }
 for(const key of ['display','lights']){
  test(`${browserName}: a stale healthy ${key} reply reads back newer application state at the same revision`,async()=>{
   const f=await fixture();f.state.device.playing=true;f.state.device.display={schema:1,supported:true,revision:1,brightness_percent:50,application:'applied'};f.state.device.lights={schema:1,supported:true,revision:1,application:'applied',settings:{enabled:true,brightness_percent:20}};const o=await open(f,browserName),{page}=o,group=key==='display'?'screen':'lights',id=key==='display'?'screen-brightness':'lights-brightness';let release,requested;const gate=new Promise(r=>release=r),started=new Promise(r=>requested=r);let attempts=0,reads=0;
   try{
    await settings(page);await page.route('**/api/'+key,async route=>{if(route.request().method()==='GET'){reads++;await route.continue();return;}attempts++;const store=f.state.device[key];if(key==='display')store.brightness_percent=35;else store.settings.brightness_percent=35;store.revision++;const raw=structuredClone(store);requested();await gate;await route.fulfill({status:200,json:raw});});await slide(page,id,35);await started;f.state.device[key].application='output_unavailable';await page.locator('#settings-stop').click();await page.waitForFunction(()=>document.getElementById('settings-stop').hidden);release();await requestsFinished(page);await page.waitForFunction(group=>/unavailable/i.test(document.getElementById(group+'-feedback').textContent),group);assert.match(await page.locator('#'+group+'-feedback').textContent(),/unavailable/i);assert.equal(await page.locator('#'+id+'-value').textContent(),'35%');assert.equal(attempts,1);assert.equal(reads,1);assert.ok(await page.locator('#connection-banner').isHidden());
   }finally{release();await o.close();}
  });
 }
 test(`${browserName}: stale healthy time-format recovery retains edits and never flashes an obsolete format`,async()=>{
  const f=await fixture();f.state.device.playing=true;f.state.stopStillPlaying=true;f.state.timeDrop=true;f.state.timeFailRead=true;const o=await open(f,browserName),{page}=o;let release,requested;const gate=new Promise(r=>release=r),started=new Promise(r=>requested=r);let reads=0;
  try{
   await settings(page);await page.locator('#time-format').selectOption('12');await page.waitForFunction(()=>document.getElementById('format-feedback').textContent.includes('before another write'));f.state.timeFailRead=false;await page.locator('#refresh').click();await page.waitForFunction(()=>document.getElementById('connection-banner').hidden);await page.route('**/api/time-format',async route=>{if(route.request().method()!=='GET'||++reads!==1){await route.continue();return;}const raw=structuredClone(f.state.device.time_format);requested();await gate;await route.fulfill({status:200,json:raw});});await page.locator('#format-recovery button').first().click();await started;f.state.device.time_format.hours=24;f.state.device.time_format.revision++;await page.locator('#settings-stop').click();await page.waitForFunction(()=>document.getElementById('settings-playback-feedback').textContent.includes('waiting for playback'));await page.evaluate(()=>{window.obsoleteFormatFlashes=0;const time=document.getElementById('next-time');new MutationObserver(()=>{if(time.textContent.includes('PM'))window.obsoleteFormatFlashes++;}).observe(time,{childList:true,characterData:true,subtree:true});});release();await page.waitForFunction(()=>document.getElementById('format-recovery').textContent.includes('Use saved values'));assert.equal(await page.locator('#time-format').inputValue(),'12');assert.equal(await page.locator('#next-time').textContent(),'15:45');assert.equal(await page.evaluate(()=>window.obsoleteFormatFlashes),0);assert.ok(await page.locator('#connection-banner').isHidden());assert.ok(await page.locator('#settings-stop').isEnabled());await page.waitForFunction(()=>document.getElementById('format-recovery').textContent.includes('Use saved values'));await page.locator('#format-recovery button').last().click();await page.waitForFunction(()=>document.getElementById('format-recovery').hidden);assert.equal(await page.locator('#time-format').inputValue(),'24');assert.equal(f.state.timeMutations,1);
  }finally{release();await o.close();}
 });
 test(`${browserName}: a stale healthy prayer confirmation keeps its draft until fresh review`,async()=>{
  const f=await fixture();f.state.device.playing=true;const o=await open(f,browserName),{page}=o;let release,requested;const gate=new Promise(r=>release=r),started=new Promise(r=>requested=r),bodies=[];
  try{
   await settings(page);await page.locator('#latitude').fill('44.4');await page.locator('#preview').click();await page.waitForFunction(()=>!document.getElementById('confirm').hidden);await page.route('**/api/settings',async route=>{const body=route.request().postDataJSON();assert.equal(body.expected_revision,f.state.device.revision);bodies.push(body);f.state.device.settings=body.settings;f.state.device.revision++;const raw=structuredClone(f.state.device);if(bodies.length===1){requested();await gate;}await route.fulfill({status:200,json:raw});});await page.locator('#confirm').click();await started;f.state.device.settings.latitude=45.123456789;f.state.device.revision++;await page.locator('#settings-stop').click();await page.waitForFunction(()=>document.getElementById('settings-stop').hidden);release();await requestsFinished(page);await page.waitForFunction(()=>document.getElementById('prayer-recovery').textContent.includes('Review prayer draft'));assert.equal(await page.locator('#latitude').inputValue(),'44.4');assert.ok(await page.locator('#confirm').isHidden());assert.match(await page.locator('#prayer-feedback').textContent(),/not confirmed|draft/i);assert.equal(bodies.length,1);await page.locator('#prayer-recovery button').first().click();await page.waitForFunction(()=>!document.getElementById('preview').disabled);assert.equal(bodies.length,1);await page.locator('#preview').click();await page.waitForFunction(()=>!document.getElementById('confirm').hidden);await page.locator('#confirm').click();await page.waitForFunction(()=>document.getElementById('prayer-feedback').textContent==='Prayer settings saved');assert.equal(bodies.length,2);assert.equal(bodies[1].expected_revision,3);assert.equal(f.state.device.settings.latitude,44.4);
  }finally{release();await o.close();}
 });
 test(`${browserName}: text and controls meet the contrast requirements`,async()=>{
  const f=await fixture(),o=await open(f,browserName),{page}=o;
  try{
   const colors=await page.evaluate(()=>{const c=getComputedStyle(document.documentElement);return Object.fromEntries(['bg','fg','muted','amber','upcoming-bg','border','surface','good','bad'].map(k=>[k,c.getPropertyValue('--'+k).trim()]));});
   const lum=h=>{const v=h.slice(1).match(/../g).map(x=>parseInt(x,16)/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4);return .2126*v[0]+.7152*v[1]+.0722*v[2];},ratio=(a,b)=>(Math.max(lum(a),lum(b))+.05)/(Math.min(lum(a),lum(b))+.05);
   for(const text of ['fg','muted','amber','good','bad'])for(const bg of ['bg','surface','upcoming-bg'])assert.ok(ratio(colors[text],colors[bg])>=4.5,`${text} on ${bg}`);
   assert.ok(ratio(colors.border,colors.surface)>=3);assert.ok(ratio(colors.bg,colors.amber)>=4.5);
  }finally{await o.close();}
 });

}

const duaBrowsers=(process.env.OPENATHAN_TEST_BROWSERS||'chromium,webkit').split(',');
for (const name of duaBrowsers) {
 test(name+' dua preferences save independently of media availability',async()=>{
  const f=await fixture();
  f.state.device.dua={schema:1,revision:1,enabled:true,ready:false,supported:false,application:'applied',state:'unavailable',phase:'idle'};
  const o=await open(f,name),{page}=o;
  try {
   await settings(page);
   await page.locator('#dua-enabled').uncheck(); await saved(page,'dua');
   assert.equal(f.state.duaMutations,1);assert.equal(f.state.device.dua.enabled,false);
   await refresh(page);await settings(page);assert.ok(!(await page.locator('#dua-enabled').isChecked()));
   f.state.duaDrop=true;await page.locator('#dua-enabled').check();await saved(page,'dua');
   assert.equal(f.state.duaMutations,2);assert.equal(f.state.device.dua.enabled,true);
   assert.ok((await page.locator('#dua-install-status').textContent()).includes('unavailable'));
   f.state.device.dua.application='storage_fault';
   await refresh(page);await settings(page);assert.ok(await page.locator('#dua-enabled').isDisabled());
   assert.equal(f.state.duaMutations,2);
  }finally{await o.close();}
 });
 test(name+' older firmware hides dua preferences',async()=>{
  const f=await fixture(),o=await open(f,name),{page}=o;
  try{await settings(page);assert.ok(await page.locator('#dua-group').isHidden());}
  finally{await o.close();}
 });
}

for (const name of duaBrowsers) test(name+' dua saves reconcile and pause retains Stop',async()=>{
 const f=await fixture();
 f.state.device.dua={schema:1,revision:1,enabled:false,ready:false,supported:true,application:'applied',state:'waiting',phase:'idle'};
 const o=await open(f,name,{viewport:{width:390,height:844}}),{page}=o;
 try {
  await settings(page); assert.ok(await page.locator('#dua-group').isVisible());
  f.state.duaDrop=true; await page.locator('#dua-enabled').check(); await saved(page,'dua');
  assert.equal(f.state.duaMutations,1);assert.ok(await page.locator('#dua-enabled').isChecked());
  f.state.device.dua.state='downloading';f.state.device.dua.total_bytes=2000;f.state.device.dua.received_bytes=1000;
  await refresh(page);await settings(page);await page.waitForFunction(()=>document.querySelector('#dua-install-status').textContent.includes('50%'));
  if(process.env.OPENATHAN_DUA_CAPTURE && name==='chromium'){for(const width of [390,1280]){await page.setViewportSize({width,height:844});await page.locator('#dua-group').screenshot({path:join(process.env.OPENATHAN_DUA_CAPTURE,`dua-${width}.png`)});}}
  f.state.device.dua.state='ready';f.state.device.dua.ready=true;f.state.device.dua.phase='pause';f.state.device.playback_busy=true;f.state.device.playing=false;f.state.device.playback_source='dua';
  await refresh(page);await page.locator('#stop').waitFor({state:'visible'});await page.locator('#stop').click();await page.locator('#stop').waitFor({state:'hidden'});
  assert.equal(f.state.device.playback_busy,false);
  await settings(page);f.state.device.dua.state='failed';f.state.device.dua.ready=false;f.state.device.dua.error='Interrupted download';
  await refresh(page);await settings(page);await page.locator('#dua-retry').waitFor({state:'visible'});await page.locator('#dua-retry').click();
  await page.waitForFunction(()=>document.querySelector('#dua-retry').hidden);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 } finally {await o.close();}
});

if(process.env.OPENATHAN_UI_CAPTURE)test('production UI visual evidence with simulated APIs',async()=>{
 const f=await fixture(),o=await open(f,'chromium'),{page}=o,out=process.env.OPENATHAN_UI_CAPTURE;
 const capture=async name=>{await page.evaluate(()=>scrollTo(0,0));await page.screenshot({path:join(out,name+'.png'),fullPage:true});};
 try{
  for(const width of [320,390,1280]){await page.setViewportSize({width,height:width===1280?900:844});await capture(width===1280?'desktop':width===390?'mobile':'phone-320');}
  await page.setViewportSize({width:390,height:844});await page.locator('#skip').click();await page.waitForFunction(()=>document.querySelector('#readiness-text').textContent==='Athan skipped today');await capture('phone-skipped');
  f.state.device.playing=true;await refresh(page);await page.waitForFunction(()=>!document.querySelector('#stop').hidden);await capture('phone-playing');await settings(page);await capture('settings-playing');
  f.state.failRead=true;await page.locator('#refresh').click();await page.waitForFunction(()=>!document.querySelector('#connection-banner').hidden);await page.locator('[data-view="today"]').click();await capture('phone-disconnected');f.state.failRead=false;await page.locator('#reconnect').click();
  f.state.device.playing=false;await settings(page);await page.locator('#refresh').click();f.state.device.revision++;await slide(page,'settings-volume',30);await page.waitForFunction(()=>document.querySelector('#preferences-feedback').textContent.includes('another client'));await capture('settings-save-failure');await page.locator('#preferences-recovery button').last().click();await page.waitForFunction(()=>document.querySelector('#preferences-recovery').hidden);
  await capture('settings');f.state.device.display={schema:1,supported:true,revision:1,brightness_percent:50,application:'applied'};f.state.device.lights={schema:1,supported:true,revision:1,application:'applied',settings:{enabled:true,brightness_percent:20}};f.state.device.firmware={version:'v0.2.0',state:'available',available:{version:'v0.3.0'},result:'',error:''};await page.locator('#refresh').click();await page.waitForFunction(()=>!document.querySelector('#hardware-group').hidden);await capture('settings-capabilities');await page.setViewportSize({width:1280,height:900});await capture('settings-desktop');await page.setViewportSize({width:320,height:900});await page.evaluate(()=>document.documentElement.style.fontSize='32px');await capture('settings-enlarged');
 }finally{await o.close();}
 const setup=await fixture();setup.state.device.setup='incomplete';setup.state.device.automatic_ready=false;const q=await open(setup,'chromium',{viewport:{width:390,height:844}});
 try{const capture=async name=>{await q.page.evaluate(()=>scrollTo(0,0));await q.page.screenshot({path:join(out,name+'.png'),fullPage:true});};await capture('setup-location');await q.page.locator('#latitude').fill('43.65');await q.page.locator('#longitude').fill('-79.38');await q.page.locator('#timezone').fill('America/Toronto');await q.page.locator('#setup-next').click();await capture('setup-calculation');await q.page.locator('#method').selectOption('north_america');await q.page.locator('#setup-next').click();await q.page.waitForFunction(()=>!document.querySelector('#prayer-preview').hidden);await capture('setup-review');}
 finally{await q.close();}
});

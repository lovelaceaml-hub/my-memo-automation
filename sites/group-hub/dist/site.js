'use strict';
const STORE_STATUS='lvz-mymemo-status-v1', STORE_CONFIG='lvz-mymemo-config-v1';
let demoMode=false, demoConfig=null;
let cloudReady=false, cloudRevision=null, syncBusy=false, syncMessage='Connecting to MyMemo';
const $=id=>document.getElementById(id);
function notify(message){$('saved').textContent=message;$('saved').hidden=false;clearTimeout(notify.timer);notify.timer=setTimeout(()=>$('saved').hidden=true,4500);}
function pickImport(){ $('import-file').value=''; $('import-file').click(); }
function welcome(message){
 $('app').replaceChildren(h('section',{class:'welcome'},h('div',null,
  h('span',{class:'eyebrow'},'SMALL EFFORTS. SHARED PURPOSE.'),
  h('h1',null,'Growing together,',h('br'),h('em',null,'day by day.')),
  h('p',{class:'intro'},'A thoughtful space for your group’s gospel activity, meaningful connections, and the next steps you take together.'),
  h('div',{class:'welcome-actions'},h('button',{class:'primary',onclick:pickImport},'Bring in MyMemo records ↗'),h('button',{class:'secondary',onclick:showDemo},'Explore an example')),
  h('p',{class:'privacy-caption'},message||'Connecting to your private MyMemo records. You can also explore an example.')),
  h('div',{class:'garden','aria-hidden':'true'},h('div',{class:'sun'}),h('div',{class:'hill'}),h('div',{class:'hill two'}),h('div',{class:'stem'}),h('div',{class:'leaf'}),h('div',{class:'leaf l2'}),h('div',{class:'leaf l3'}),h('div',{class:'garden-note'},h('span',null,'ONE GROUP. MANY SMALL STEPS.'),'Every effort matters.'))),
  h('section',{class:'feature-row','aria-label':'What you can do'},[
   ['01','See the whole picture','Weekly and monthly summaries bring your group’s activity and progress into focus.'],
   ['02','Care for each person','Find member activity, study records, education progress, and thoughtful follow-up.'],
   ['03','Move forward together','Set goals, organize units, and keep the next step clear for everyone.']
  ].map(([num,title,desc])=>h('article',null,h('span',{class:'feature-num'},num),h('h2',null,title),h('p',null,desc)))));
 updateShell();
}
function dashboardHeading(){return h('header',{class:'dashboard-heading',id:'top'},h('div',null,h('span',{class:'eyebrow'},'LAS VEGAS ZION / GROUP HUB'),h('h1',null,'A little progress, together.'),h('p',{class:'small muted'},`Records through ${longDay(S.status.today||S.today)} · ${demoMode ? 'Example' : cloudReady ? 'Nightly MyMemo export' : 'Offline copy'}`)),h('span',{class:'private-label'},demoMode?'EXAMPLE DATA':cloudReady?'PRIVATE CLOUD':'OFFLINE COPY'));}
function updateShell(){
 $('data-state').textContent=demoMode?'Example data':syncMessage;
 $('return-records').hidden=!demoMode;
 document.querySelectorAll('[data-view]').forEach(b=>b.classList.toggle('active',!!S.status&&S.tab===b.dataset.view));
 $('export-backup').disabled=!S.status||demoMode; $('export-goals').disabled=!S.status||demoMode;
 if(demoMode&&!document.querySelector('.demo-notice')) $('app').prepend(h('div',{class:'demo-notice'},h('span',null,'Example only · These are fictional members and numbers.'),h('button',{onclick:returnRecords},'Exit example')));
}
function validStatus(s){
 if(!s||typeof s!=='object'||!Array.isArray(s.roster)||!Array.isArray(s.daily))throw Error('Choose a MyMemo status.json export or a Group Hub backup.');
 if(s.roster.length>10000||s.daily.length>500000)throw Error('This file is too large for the group dashboard.');
 if(!s.roster.every(r=>r&&typeof r.name==='string'))throw Error('The member list is not valid.');
 if(!s.daily.every(r=>r&&typeof r.name==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(r.date)&&Number.isFinite(Date.parse(r.date))&&(!r.acts||Array.isArray(r.acts))))throw Error('The daily activity records are not valid.');
 if(s.today&&!/^\d{4}-\d{2}-\d{2}$/.test(s.today))throw Error('The export date is not valid.');
 for(const key of ['zoom','evaluations','education','subjects'])if(s[key]&&!Array.isArray(s[key]))throw Error(`The ${key} records are not valid.`);
 return s;
}
function validConfig(c){if(!c||typeof c!=='object'||Array.isArray(c))throw Error('The settings format is not valid.');if(c.categories&&!Array.isArray(c.categories))throw Error('Categories must be a list.');return G.normalize(c);}
$('import-file').addEventListener('change',async e=>{
 const file=e.target.files[0];if(!file)return;
 try{
  if(file.size>30*1024*1024)throw Error('Choose an export smaller than 30 MB.');
  const data=JSON.parse(await file.text());
  const next=validStatus(data.format==='mymemo-group-hub-backup'?data.status:data);
  const config=data.format==='mymemo-group-hub-backup'?validConfig(data.config):demoMode?readConfig():S.config;
  // Validate rendering before committing browser storage. No network request is made.
  const previous={status:S.status,config:S.config,week:S.week,person:S.person,tab:S.tab,demo:demoMode};
  try{S.status=next;S.config=config;S.week=null;S.person=null;S.tab='summary';S.error='';demoMode=false;render();
   const oldStatus=localStorage.getItem(STORE_STATUS),oldConfig=localStorage.getItem(STORE_CONFIG);
   try{localStorage.setItem(STORE_STATUS,JSON.stringify(next));localStorage.setItem(STORE_CONFIG,JSON.stringify(config));}
   catch(err){if(oldStatus===null)localStorage.removeItem(STORE_STATUS);else localStorage.setItem(STORE_STATUS,oldStatus);if(oldConfig===null)localStorage.removeItem(STORE_CONFIG);else localStorage.setItem(STORE_CONFIG,oldConfig);throw Error('Device storage is full. Your previous records were kept.');}
  }catch(err){Object.assign(S,previous);demoMode=previous.demo;render();throw err;}
  $('manage').close();notify('Local preview loaded. Refresh returns to your connected records.');
 }catch(err){notify(err instanceof SyntaxError?'This is not a valid JSON file.':err.message);}
});
function readConfig(){try{return validConfig(JSON.parse(localStorage.getItem(STORE_CONFIG))||G.normalize(null));}catch{return G.normalize(null);}}
function returnRecords(){clearTimeout(save.timer);dirty=false;demoMode=false;S.status=null;S.week=null;S.person=null;S.tab='summary';S.error='';S.config=readConfig();try{const raw=localStorage.getItem(STORE_STATUS);if(raw)S.status=validStatus(JSON.parse(raw));}catch{notify('Saved records could not be read. Import your backup.');}render();$('manage').close();}
function showDemo(){
 clearTimeout(save.timer);dirty=false;demoMode=true;S.config=G.normalize(null);S.week=null;S.person=null;S.tab='summary';S.error='';
 const names=['Member A','Member B','Member C','Member D'];
 const daily=[];
 for(let day=41;day>=0;day--){const date=G.addDays(S.today,-day);names.forEach((name,i)=>{const complete=(day+i)%5!==0;daily.push({date,name,memo:complete?'Completed':'Not entered',acts:complete?['Online Mission',...((day+i)%3===0?['Street Preaching']:[])]:[],connected:(day+i)%4===0?1:0,unconnected:(day+i)%3===0?3+i:0,prayer:(day+i)%4!==0?'Attended':'Absent',prayerMinutes:(day+i)%4!==0?25:0,studies:[],educated:[]});});}
 S.status={today:S.today,roster:names.map(name=>({name,full:name,inMyMemo:true})),daily,zoom:[],evaluations:[],education:[],subjects:[],records:{}};
 render();$('manage').close();$('launcher').close();
}
function download(name,data){const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));const a=h('a',{href:url,download:name});document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}
$('export-backup').onclick=()=>{if(!S.status||demoMode)return;download(`mymemo-group-backup-${S.today}.json`,{format:'mymemo-group-hub-backup',exportedAt:new Date().toISOString(),status:S.status,config:S.config});};
$('export-goals').onclick=()=>{if(!S.status||demoMode)return;download('goals.json',S.config);};
$('import-top').onclick=()=>{if(dirty)notify('Finish saving your changes before refreshing.');else refreshCloud();};$('import-records').onclick=pickImport;$('demo-button').onclick=showDemo;$('return-records').onclick=returnRecords;
$('apps-button').onclick=()=>$('launcher').showModal();$('manage-button').onclick=()=>$('manage').showModal();
$('home-link').onclick=e=>{e.preventDefault();if(S.status)go('summary');else welcome();};
function visit(tab){if(S.status)go(tab);else notify('Import your records or explore the example to open this view.');$('launcher').close();}
$('app-grid').replaceChildren(...TABS.map(([id,label])=>h('button',{onclick:()=>visit(id)},label)),h('button',{onclick:()=>window.open('https://mm.watv.org','_blank','noopener,noreferrer')},'Open MyMemo ↗'));
 document.querySelectorAll('[data-view]').forEach(b=>b.onclick=()=>visit(b.dataset.view));
 document.querySelectorAll('.close-dialog').forEach(b=>b.onclick=()=>b.closest('dialog').close());
 document.querySelectorAll('dialog').forEach(d=>d.addEventListener('click',e=>{if(e.target===d){const r=d.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)d.close();}}));
 S.today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Los_Angeles'}).format(new Date());S.readonly=false;
 returnRecords();

async function apiCall(path,options={}){
 const response=await fetch(path,{...options,headers:{'content-type':'application/json',...(options.headers||{})},cache:'no-store'});
 let body;try{body=await response.json()}catch{throw Error('Sign in again to reconnect.');}
 if(!response.ok)throw Error(body.error||'Connection unavailable.');return body;
}
let saveQueue=Promise.resolve();
function saveCloud(config){
 const operation=saveQueue.then(()=>writeCloud(config));saveQueue=operation.catch(()=>{});return operation;
}
async function writeCloud(config){
 if(!cloudReady)throw Error('Not connected. Your changes remain on this device.');
 const result=await apiCall('/api/settings',{method:'PUT',body:JSON.stringify({config,revision:cloudRevision})});
 cloudRevision=result.revision;
}
async function refreshCloud(){
 if(syncBusy||demoMode||dirty)return;
 syncBusy=true;syncMessage='Checking for updates';updateShell();
 try{
  const [source,settings]=await Promise.all([apiCall('/api/status'),apiCall('/api/settings')]);
  if(demoMode||dirty)return;
  if(source.data){validStatus(source.data.status);S.status=source.data.status;localStorage.setItem(STORE_STATUS,JSON.stringify(S.status));}
  S.config=settings.data?validConfig(settings.data):G.normalize(null);cloudRevision=settings.revision;
  localStorage.setItem(STORE_CONFIG,JSON.stringify(S.config));cloudReady=true;
  syncMessage=source.data?'Connected · '+shortDay(source.data.status.today):'Connected · awaiting first export';
  S.error='';render();
 }catch(error){syncMessage='Offline · showing saved records';notify(error.message);updateShell();}
 finally{syncBusy=false;}
}
$('refresh-cloud').onclick=()=>{if(dirty)notify('Unsaved changes: use Retry save or download a backup before refreshing.');else refreshCloud();};
$('retry-save').onclick=()=>{if(dirty&&!demoMode)save(false);else notify('No unsaved changes.');};
window.addEventListener('focus',()=>refreshCloud());
setInterval(()=>refreshCloud(),5*60*1000);
window.addEventListener('beforeunload',e=>{if(dirty&&!demoMode){e.preventDefault();e.returnValue='';}});
// Swipe between primary sections, leaving tables and form controls to native gestures.
let swipeStart=null;
$('app').addEventListener('touchstart',e=>{if(e.target.closest('input,select,textarea,button,a,.scroll,.tabs'))return;swipeStart={x:e.touches[0].clientX,y:e.touches[0].clientY};},{passive:true});
$('app').addEventListener('touchend',e=>{if(!swipeStart||!S.status)return;const dx=e.changedTouches[0].clientX-swipeStart.x,dy=e.changedTouches[0].clientY-swipeStart.y;swipeStart=null;const i=MAIN.indexOf(S.tab);if(Math.abs(dx)>80&&Math.abs(dx)>Math.abs(dy)*2&&i>=0){const next=MAIN[i+(dx<0?1:-1)];if(next)go(next);}}, {passive:true});
refreshCloud();

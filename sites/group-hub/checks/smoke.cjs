const vm=require('node:vm'),fs=require('node:fs'),assert=require('node:assert/strict');
const ids=new Map();
class El{constructor(tag){this.tagName=tag.toUpperCase();this.children=[];this.style={};this.dataset={};this.events={};this.classList={toggle(){}};this.clientWidth=500;this.value='';}setAttribute(k,v){this[k]=v;}addEventListener(k,v){this.events[k]=v;}append(...x){this.children.push(...x);}prepend(...x){this.children.unshift(...x);}replaceChildren(...x){this.children=x;}focus(){}close(){}showModal(){}click(){}remove(){}getBoundingClientRect(){return {left:0,right:500,top:0,bottom:500};}}
const document={createElement:t=>new El(t),createElementNS:(_,t)=>new El(t),getElementById:id=>{if(!ids.has(id))ids.set(id,new El('div'));return ids.get(id);},querySelectorAll:()=>[],querySelector:()=>null,body:new El('body')};
const data=new Map();const localStorage={getItem:k=>data.get(k)||null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};
const sandbox={setInterval:()=>0,fetch:async()=>{throw Error("Offline fixture")},document,localStorage,console,Intl,Date,URL,Blob,setTimeout,clearTimeout,history:{replaceState(){}},location:{hash:''}};sandbox.window=sandbox;sandbox.self=sandbox;sandbox.addEventListener=()=>{};sandbox.scrollTo=()=>{};
vm.createContext(sandbox);
for(const file of ['groupgoals.js','dashboard.js','site.js'])vm.runInContext(fs.readFileSync('dist/'+file,'utf8'),sandbox,{filename:file});
assert(ids.get('app').children.length>0);
vm.runInContext('showDemo(); for(const [id] of TABS) go(id);',sandbox);
assert.equal(vm.runInContext('S.status.roster.length',sandbox),4);
assert.equal(data.size,0,'Demo must not persist');
assert.equal(vm.runInContext('G.statsFor(S.status,S.config,"Member A",S.status.daily[0].date,S.today).preaching.known',sandbox),true);
vm.runInContext('returnRecords()',sandbox);
assert.equal(vm.runInContext('S.status',sandbox),null);
(async()=>{
 const fixture={today:'2026-11-11',roster:[{name:'Test Member',full:'Test Member',inMyMemo:true}],daily:[{date:'2026-11-10',name:'Test Member',memo:'Completed',acts:['Online Mission'],connected:1,unconnected:3,prayer:'Attended',prayerMinutes:30}],zoom:[],education:[],evaluations:[],subjects:[],records:{}};
 const handler=ids.get('import-file').events.change;
 await handler({target:{files:[{size:500,text:async()=>JSON.stringify(fixture)}]}});
 assert.equal(vm.runInContext('S.status.roster[0].name',sandbox),'Test Member');assert.equal(data.size,2);
 vm.runInContext('cloudReady=true; saveCloud=async()=>{}; S.config.categories[0].goal=7;save(false)',sandbox);
 await new Promise(r=>setTimeout(r,650));
 vm.runInContext('returnRecords()',sandbox);assert.equal(vm.runInContext('S.config.categories[0].goal',sandbox),7);
 await handler({target:{files:[{size:5,text:async()=>'{bad'}]}});
 assert.equal(vm.runInContext('S.status.roster[0].name',sandbox),'Test Member');
 console.log('PASS: empty state; 15 sample views; demo isolation; synthetic import; goal persistence; invalid import preservation. Browser layout not verified.');
})().catch(e=>{console.error(e);process.exitCode=1});

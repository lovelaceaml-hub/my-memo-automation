const json=(data,status=200,headers={})=>Response.json(data,{status,headers:{'cache-control':'private, no-store',...headers}});
export async function api(request,env){
 const url=new URL(request.url), path=url.pathname;
 if(!env.BUCKET)return json({error:'Cloud storage is unavailable.'},503);
 const user=request.headers.get('oai-authenticated-user-id');
 if(path!='/api/ingest'&&!user)return json({error:'Sign in to your private Site to continue.'},401);
 if(!['GET','HEAD'].includes(request.method)){
  const origin=request.headers.get('origin');
  if(origin&&origin!==url.origin)return json({error:'Origin not allowed.'},403);
  if(path!='/api/ingest'&&origin!==url.origin)return json({error:'Origin required.'},403);
 }
 if(request.method==='GET'&&(path==='/api/status'||path==='/api/settings')){
  const obj=await env.BUCKET.get(path==='/api/status'?'source/current':'config/main');
  return json(obj?{data:await obj.json(),revision:obj.etag}:{data:null,revision:null});
 }
 if(path==='/api/ingest'&&request.method==='POST'){
  // The unchanged owner-private Sites boundary authenticates service requests.
  if(request.headers.get('origin'))return json({error:'Use the export service.'},403);
  const text=await request.text();if(text.length>4000000)return json({error:'Export too large.'},413);
  let data;try{data=JSON.parse(text)}catch{return json({error:'Invalid JSON.'},400)}
  const config=data.config;data=data.status||data;
  if(!Array.isArray(data.roster)||!Array.isArray(data.daily)||!/^\d{4}-\d{2}-\d{2}$/.test(data.today||''))return json({error:'Invalid MyMemo export.'},400);
  const old=await env.BUCKET.get('source/current');
  if(old){const prior=await old.json();if(prior.status.today>data.today)return json({error:'Older export rejected.'},409)}
  await env.BUCKET.put('source/current',JSON.stringify({status:data,receivedAt:new Date().toISOString()}));
  if(config&&Array.isArray(config.categories)&&Array.isArray(config.units))await env.BUCKET.put('config/main',JSON.stringify(config),{onlyIf:{etagDoesNotMatch:'*'}});
  return json({ok:true,recordsThrough:data.today});
 }
 if(path==='/api/settings'&&request.method==='PUT'){
  const text=await request.text();if(text.length>1000000)return json({error:'Settings too large.'},413);
  let body;try{body=JSON.parse(text)}catch{return json({error:'Invalid JSON.'},400)}
  if(!body.config||!Array.isArray(body.config.categories)||!Array.isArray(body.config.units))return json({error:'Invalid settings.'},400);
  if(body.revision!==null&&typeof body.revision!=='string')return json({error:'Revision required.'},400);
  const result=await env.BUCKET.put('config/main',JSON.stringify(body.config),{onlyIf:body.revision?{etagMatches:body.revision}:{etagDoesNotMatch:'*'}});
  if(!result)return json({error:'Settings changed on another device. Export your changes, then refresh before editing again.'},409);
  return json({ok:true,revision:result.etag});
 }
 return json({error:'Not found.'},404);
}

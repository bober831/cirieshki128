const $=s=>document.querySelector(s);
async function api(url,method="GET",body){const r=await fetch(url,{method,headers:body?{"Content-Type":"application/json"}:{},body:body?JSON.stringify(body):undefined});const d=await r.json();if(!r.ok)throw Error(d.error||"Ошибка");return d}
async function load(){const me=await api("/api/me");$("#adminLogin").hidden=me.admin;$("#manage").hidden=!me.admin;if(me.admin)await list()}
async function list(){const rows=await api("/api/keys");$("#keys").innerHTML="";for(const k of rows){const li=document.createElement("li");li.textContent=`${k.label} — ${new Date(k.created_at).toLocaleString()}`;const b=document.createElement("button");b.textContent="Удалить";b.onclick=async()=>{await api(`/api/keys/${k.id}`,"DELETE");await list()};li.append(b);$("#keys").append(li)}}
$("#adminForm").onsubmit=async e=>{e.preventDefault();try{await api("/api/admin/login","POST",Object.fromEntries(new FormData(e.target)));$("#error").textContent="";await load()}catch(x){$("#error").textContent=x.message}};
$("#newKey").onsubmit=async e=>{e.preventDefault();try{const d=await api("/api/keys","POST",{label:new FormData(e.target).get("label")});$("#created").textContent=`Новый ключ (скопируйте сейчас): ${d.key}`;e.target.reset();await list()}catch(x){$("#error").textContent=x.message}};
$("#adminLogout").onclick=async()=>{await api("/api/logout","POST",{});await load()};
load().catch(x=>$("#error").textContent=x.message);

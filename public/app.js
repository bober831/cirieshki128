const $ = s => document.querySelector(s);
const gate=$("#gate"), workspace=$("#workspace"), picker=$("#files");
let selected=[], chats=[], activeId=null, busy=false;
const STORAGE="echo_ai_chats_v2";
const makeId=()=>crypto.randomUUID();
function save(){localStorage.setItem(STORAGE,JSON.stringify(chats))}
function active(){return chats.find(c=>c.id===activeId)}
function newChat(){const c={id:makeId(),title:"Новый чат",messages:[],updated:Date.now()};chats.unshift(c);activeId=c.id;save();render()}
function loadChats(){try{const v=JSON.parse(localStorage.getItem(STORAGE)||"[]");chats=Array.isArray(v)?v:[]}catch{chats=[]}if(!chats.length)newChat();else{activeId=chats[0].id;render()}}
async function api(url,body){const r=await fetch(url,{method:body?"POST":"GET",headers:body?{"Content-Type":"application/json"}:{},body:body?JSON.stringify(body):undefined});const d=await r.json();if(!r.ok)throw Error(d.error||"Ошибка");return d}
async function refresh(){const me=await api("/api/me");gate.hidden=me.authenticated;workspace.hidden=!me.authenticated;if(me.authenticated)loadChats()}
function render(){
 const c=active();$("#chatTitle").textContent=c?.title||"Новый чат";
 $("#chatList").innerHTML="";
 chats.sort((a,b)=>b.updated-a.updated).forEach(item=>{const b=document.createElement("button");b.className="chat-link"+(item.id===activeId?" active":"");b.textContent=item.title;b.onclick=()=>{activeId=item.id;render()};const del=document.createElement("span");del.textContent="×";del.className="delete-chat";del.title="Удалить чат";del.onclick=e=>{e.stopPropagation();if(!confirm("Удалить этот чат?"))return;chats=chats.filter(x=>x.id!==item.id);if(!chats.length)newChat();else{activeId=chats[0].id;save();render()}};b.append(del);$("#chatList").append(b)});
 const box=$("#messages");box.innerHTML="";
 if(!c?.messages.length){const w=document.createElement("div");w.className="welcome";w.innerHTML="<h2>Чем могу помочь?</h2><p class='muted'>Задайте вопрос или прикрепите файлы. Здесь будет виден каждый этап работы моделей.</p>";box.append(w)}
 for(const m of c?.messages||[]){const el=document.createElement("article");el.className="message "+m.role;const label=document.createElement("div");label.className="message-label";label.textContent=m.role==="user"?"Вы":"Echo AI";const body=document.createElement("div");body.className="message-body";body.textContent=m.content;el.append(label,body);box.append(el)}
 box.scrollTop=box.scrollHeight;
}
function renderFiles(){const box=$("#preview");box.innerHTML="";selected.forEach((f,i)=>{const row=document.createElement("div");row.className="file";row.textContent=`${f.name} (${(f.size/1048576).toFixed(2)} МБ) `;const b=document.createElement("button");b.type="button";b.className="remove";b.textContent="Убрать";b.onclick=()=>{selected.splice(i,1);renderFiles()};row.append(b);box.append(row)})}
function progress(item){
 $("#process").hidden=false;
 if(item.type==="start"){$("#steps").innerHTML="";addStep(item.message,"running");return}
 if(item.type==="model"||item.type==="synthesis"){
   const id=item.type==="model"?"model-"+item.id:"synthesis";
   let el=document.getElementById(id);
   if(!el){el=document.createElement("div");el.id=id;el.className="step";$("#steps").append(el)}
   el.className="step "+(item.status||"running");
   el.textContent=(item.status==="done"?"✓ ":item.status==="error"?"⚠ ":"⏳ ")+(item.message||item.model||"Обработка");
 }
}
function addStep(message,status="running"){const el=document.createElement("div");el.className="step "+status;el.textContent="⏳ "+message;$("#steps").append(el)}
picker.onchange=()=>{const incoming=Array.from(picker.files);if(selected.length+incoming.length>50){alert("Можно выбрать максимум 50 файлов");picker.value="";return}selected.push(...incoming);if(selected.some(f=>f.size>5*1048576)||selected.reduce((s,f)=>s+f.size,0)>20*1048576){selected.splice(selected.length-incoming.length,incoming.length);alert("Лимит: 5 МБ на файл и 20 МБ суммарно")}picker.value="";renderFiles()};
$("#login").onsubmit=async e=>{e.preventDefault();try{await api("/api/login",{key:new FormData(e.target).get("key")});await refresh()}catch(x){alert(x.message)}};
$("#logout").onclick=async()=>{await api("/api/logout",{});await refresh()};
$("#newChat").onclick=()=>newChat();
$("#ask").onsubmit=async e=>{
 e.preventDefault();if(busy)return;
 const prompt=String(new FormData(e.target).get("prompt")||"").trim();if(!prompt&&!selected.length)return;
 const c=active()|| (newChat(),active());busy=true;$("#send").disabled=true;$("#send").textContent="Работаю…";
 const userText=prompt+(selected.length?`\n\n[Прикреплено файлов: ${selected.length}]`:"");
 c.messages.push({role:"user",content:userText});if(c.title==="Новый чат")c.title=(prompt||selected[0]?.name||"Новый чат").slice(0,42);c.updated=Date.now();save();render();
 const files=selected.slice();selected=[];renderFiles();const form=new FormData();form.append("prompt",prompt);files.forEach(f=>form.append("files",f));
 $("#process").hidden=false;$("#steps").innerHTML="";$("#steps").append(Object.assign(document.createElement("div"),{className:"step running",textContent:"⏳ Отправляю запрос…"}));
 try{
  const response=await fetch("/api/chat",{method:"POST",body:form});
  if(!response.ok){const d=await response.json().catch(()=>({}));throw Error(d.error||"Ошибка сервера")}
  const reader=response.body.getReader(),decoder=new TextDecoder();let buffer="",result=null,failure=null;
  while(true){const {value,done}=await reader.read();if(done)break;buffer+=decoder.decode(value,{stream:true});const chunks=buffer.split("\n\n");buffer=chunks.pop()||"";
   for(const chunk of chunks){const event=(chunk.match(/^event:\s*(.+)$/m)||[])[1];const raw=(chunk.match(/^data:\s*(.+)$/m)||[])[1];if(!raw)continue;const data=JSON.parse(raw);if(event==="progress")progress(data);if(event==="result")result=data;if(event==="failure")failure=data.error}
  }
  if(failure)throw Error(failure);if(!result?.answer)throw Error("Сервер завершил работу без итогового ответа");
  c.messages.push({role:"assistant",content:result.answer+(result.errors?.length?`\n\nПредупреждения: ${result.errors.join("; ")}`:"")});
 }catch(x){c.messages.push({role:"assistant",content:"Не удалось получить ответ: "+x.message})}
 finally{c.updated=Date.now();save();render();busy=false;$("#send").disabled=false;$("#send").textContent="Отправить ↑";$("#ask textarea").value=""}
};
refresh().catch(e=>alert(e.message));

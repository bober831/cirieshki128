const $=s=>document.querySelector(s), gate=$("#gate"), chat=$("#chat");
async function api(url,body){const r=await fetch(url,{method:body?"POST":"GET",headers:body?{"Content-Type":"application/json"}:{},body:body?JSON.stringify(body):undefined});const d=await r.json();if(!r.ok)throw Error(d.error||"Ошибка");return d}
async function refresh(){const me=await api("/api/me");gate.hidden=me.authenticated;chat.hidden=!me.authenticated}
$("#login").onsubmit=async e=>{e.preventDefault();try{await api("/api/login",{key:new FormData(e.target).get("key")});await refresh()}catch(x){alert(x.message)}};
$("#logout").onclick=async()=>{await api("/api/logout",{});await refresh()};
$("#ask").onsubmit=async e=>{e.preventDefault();$("#status").textContent="Модели анализируют запрос…";$("#answer").textContent="";try{const d=await api("/api/chat",{prompt:new FormData(e.target).get("prompt")});$("#answer").textContent=d.answer+`\n\nПроверок успешно: ${d.passesSucceeded}/${d.passesRequested}`;if(d.errors.length)$("#answer").textContent+="\nОшибки: "+d.errors.join("; ");}catch(x){$("#answer").textContent=x.message}finally{$("#status").textContent=""}};
refresh().catch(()=>{});
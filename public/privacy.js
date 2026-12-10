(() => {
  "use strict";
  // Accidental-exposure protection only. Browsers cannot selectively hide
  // content from OBS, Veyon, or OS-level screen capture.
  if (window.__echoPrivacyLockInstalled) return;
  window.__echoPrivacyLockInstalled = true;

  let overlay, toggle;

  const css = document.createElement("style");
  css.textContent = `
    #echo-privacy-toggle{position:fixed;right:16px;bottom:16px;z-index:2147483000;border:1px solid #ffffff30;border-radius:999px;padding:11px 16px;background:#202b3b;color:#fff;font:600 14px system-ui;cursor:pointer;box-shadow:0 8px 28px #0005}
    #echo-privacy-overlay{position:fixed;inset:0;z-index:2147483001;display:grid;place-items:center;padding:24px;background:#080c13fa;color:#eef3fb;font-family:system-ui;text-align:center}
    #echo-privacy-overlay[hidden]{display:none!important}
    #echo-privacy-overlay .card{max-width:420px}
    #echo-privacy-overlay h2{margin:0 0 10px;font-size:24px}
    #echo-privacy-overlay p{margin:0 0 22px;color:#aebbd0;line-height:1.55}
    #echo-privacy-unlock{border:0;border-radius:12px;padding:12px 20px;background:#dce9ff;color:#142238;font:700 15px system-ui;cursor:pointer}
    body.echo-privacy-locked>:not(#echo-privacy-overlay):not(#echo-privacy-toggle){filter:blur(18px)!important;pointer-events:none!important;user-select:none!important}
    #echo-privacy-toggle:focus-visible,#echo-privacy-unlock:focus-visible{outline:3px solid #91baff;outline-offset:3px}
    @media(max-width:600px){#echo-privacy-toggle{right:12px;bottom:12px;padding:10px 13px}}
  `;
  document.head.append(css);

  function createUI(){
    if(toggle && overlay) return;
    toggle=document.createElement("button");
    toggle.id="echo-privacy-toggle";
    toggle.type="button";
    toggle.textContent="🔒 Скрыть экран";
    toggle.setAttribute("aria-label","Скрыть содержимое сайта");
    toggle.addEventListener("click",lock);

    overlay=document.createElement("section");
    overlay.id="echo-privacy-overlay";
    overlay.hidden=true;
    overlay.setAttribute("role","dialog");
    overlay.setAttribute("aria-modal","true");
    overlay.setAttribute("aria-labelledby","echo-privacy-title");
    const card=document.createElement("div");
    card.className="card";
    const title=document.createElement("h2");
    title.id="echo-privacy-title";
    title.textContent="🔒 Содержимое скрыто";
    const description=document.createElement("p");
    description.textContent="Страница заблокирована режимом конфиденциальности. Для возврата подтвердите действие.";
    const reveal=document.createElement("button");
    reveal.id="echo-privacy-unlock";
    reveal.type="button";
    reveal.textContent="Показать содержимое";
    reveal.addEventListener("click",unlock);
    card.append(title,description,reveal);
    overlay.append(card);
    document.body.append(toggle,overlay);
  }

  function lock(){
    if(!document.body) return;
    createUI();
    document.body.classList.add("echo-privacy-locked");
    overlay.hidden=false;
    toggle.textContent="🔒 Экран скрыт";
    toggle.setAttribute("aria-pressed","true");
    document.getElementById("echo-privacy-unlock").focus({preventScroll:true});
  }

  function unlock(){
    if(document.visibilityState!=="visible" || !document.hasFocus()){
      const p=overlay.querySelector("p");
      p.textContent="Вернитесь к активной вкладке и окну, затем нажмите кнопку ещё раз.";
      return;
    }
    document.body.classList.remove("echo-privacy-locked");
    overlay.hidden=true;
    toggle.textContent="🔒 Скрыть экран";
    toggle.setAttribute("aria-pressed","false");
    toggle.focus({preventScroll:true});
  }

  function ready(){
    createUI();
    if(document.visibilityState!=="visible" || !document.hasFocus()) lock();
  }
  if(document.readyState==="loading") document.addEventListener("DOMContentLoaded",ready,{once:true});
  else ready();

  document.addEventListener("visibilitychange",()=>{if(document.visibilityState!=="visible") lock();});
  window.addEventListener("blur",lock);
  window.addEventListener("pagehide",lock);
  window.addEventListener("pageshow",()=>{if(document.visibilityState!=="visible" || !document.hasFocus()) lock();});
  // Never unlock automatically on focus; an explicit click is required.
})();
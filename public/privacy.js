(() => {
  // A normal browser cannot detect recording started by an external OS application.
  // Provide a manual privacy shield and keep the existing best-effort blur masking.
  let overlay = null;
  let manual = false;
  let blurred = false;

  const ensureOverlay = () => {
    if (overlay) return overlay;
    overlay = document.createElement("div");
    overlay.id = "echo-privacy-mask";
    overlay.setAttribute("role", "status");
    overlay.setAttribute("aria-label", "Режим приватности включён");
    Object.assign(overlay.style, {
      position: "fixed", inset: "0", zIndex: "2147483647",
      display: "none", placeItems: "center", background: "#858b94",
      color: "#20242a", font: "600 16px system-ui", textAlign: "center",
      padding: "24px", userSelect: "none"
    });
    const message = document.createElement("div");
    message.textContent = "Содержимое Echo AI скрыто";
    const hint = document.createElement("div");
    hint.textContent = "Нажмите Ctrl + Shift + H, чтобы вернуть экран";
    hint.style.cssText = "margin-top:12px;font-size:13px;font-weight:400";
    const inner = document.createElement("div");
    inner.append(message, hint);
    overlay.append(inner);
    document.documentElement.appendChild(overlay);
    return overlay;
  };

  const render = () => {
    const active = manual || blurred;
    const node = ensureOverlay();
    node.style.display = active ? "grid" : "none";
    document.documentElement.style.overflow = active ? "hidden" : "";
    const button = document.getElementById("echo-privacy-toggle");
    if (button) {
      button.textContent = manual ? "Показать экран" : "Скрыть экран";
      button.setAttribute("aria-pressed", String(manual));
    }
  };

  const toggleManual = () => {
    manual = !manual;
    render();
  };

  const button = document.createElement("button");
  button.id = "echo-privacy-toggle";
  button.type = "button";
  button.textContent = "Скрыть экран";
  button.title = "Режим приватности (Ctrl + Shift + H)";
  Object.assign(button.style, {
    position: "fixed", right: "14px", bottom: "14px", zIndex: "2147483646",
    padding: "10px 14px", border: "1px solid #596273", borderRadius: "10px",
    background: "#202938", color: "#fff", font: "600 13px system-ui",
    cursor: "pointer", boxShadow: "0 3px 14px #0005"
  });
  button.addEventListener("click", toggleManual);
  document.addEventListener("DOMContentLoaded", () => document.body.appendChild(button));
  if (document.body) document.body.appendChild(button);

  document.addEventListener("keydown", event => {
    if (event.ctrlKey && event.shiftKey && event.key.toLowerCase() === "h") {
      event.preventDefault();
      toggleManual();
    }
  });

  document.addEventListener("visibilitychange", () => {
    blurred = document.visibilityState === "hidden";
    render();
  });
  window.addEventListener("blur", () => { blurred = true; render(); });
  window.addEventListener("focus", () => {
    if (document.visibilityState === "visible") {
      blurred = false;
      render();
    }
  });
  render();
})();

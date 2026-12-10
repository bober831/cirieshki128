(() => {
  // Browsers do not expose a reliable API for detecting OS-level screen recording.
  // This only masks the page while its tab/window is hidden or loses focus.
  let overlay;
  const show = () => {
    if (!overlay) {
      overlay = document.createElement("div");
      overlay.id = "echo-privacy-mask";
      overlay.setAttribute("aria-hidden", "true");
      Object.assign(overlay.style, {
        position: "fixed", inset: "0", zIndex: "2147483647",
        display: "grid", placeItems: "center", background: "#858b94",
        color: "#20242a", font: "600 15px system-ui", textAlign: "center",
        padding: "24px", userSelect: "none"
      });
      overlay.textContent = "Содержимое временно скрыто";
    }
    if (!overlay.isConnected) document.documentElement.appendChild(overlay);
  };
  const hide = () => { if (overlay?.isConnected) overlay.remove(); };
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") show();
    else hide();
  });
  window.addEventListener("blur", show);
  window.addEventListener("focus", () => {
    if (document.visibilityState === "visible") hide();
  });
})();

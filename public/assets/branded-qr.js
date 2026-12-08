(function () {
  /**
   * Renders a clean, high-contrast, pure black-on-white QR code with a proper
   * white quiet zone so every phone camera scans it reliably on screen or print.
   */
  window.renderBrandedQr = function renderBrandedQr(container, text, size = 180) {
    if (!container) return;
    container.innerHTML = "";
    if (!text || typeof QRCode === "undefined") {
      container.innerHTML = '<div class="empty">Unable to generate QR</div>';
      return;
    }

    const wrap = document.createElement("div");
    wrap.className = "branded-qr-wrap";
    wrap.style.width = `${size}px`;
    wrap.style.height = `${size}px`;

    const qrInner = document.createElement("div");
    qrInner.className = "branded-qr-code";
    wrap.appendChild(qrInner);

    new QRCode(qrInner, {
      text,
      width: size,
      height: size,
      colorDark: "#000000",
      colorLight: "#ffffff",
      correctLevel: QRCode.CorrectLevel.M,
    });

    container.appendChild(wrap);
  };
})();

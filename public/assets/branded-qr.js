(function () {
  /**
   * Renders a QR code with High error correction (H) and the EST logo
   * centered inside a crisp white badge so it scans reliably in print and on screen.
   */
  window.renderBrandedQr = function renderBrandedQr(container, text, size = 180) {
    if (!container) return;
    container.innerHTML = "";
    if (!text || typeof QRCode === "undefined") {
      container.innerHTML = '<div class="empty">تعذر توليد الكود</div>';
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
      colorDark: "#0f172a",
      colorLight: "#ffffff",
      correctLevel: QRCode.CorrectLevel.H,
    });

    const badge = document.createElement("div");
    badge.className = "branded-qr-logo";
    const img = document.createElement("img");
    img.src = "/assets/est-logo.png";
    img.alt = "EST";
    badge.appendChild(img);
    wrap.appendChild(badge);

    container.appendChild(wrap);
  };
})();

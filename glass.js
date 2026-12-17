/* Liquid glass — convex squircle refraction + specular, after kube.io
   https://kube.io/blog/liquid-glass-css-svg/ */
(function (global) {
  "use strict";

  const SVG_NS = "http://www.w3.org/2000/xml";
  const NS = "http://www.w3.org/2000/svg";
  let uid = 0;
  let defsHost = null;

  function supportsBackdropSvg() {
    const ua = navigator.userAgent;
    if (/Firefox\//.test(ua)) return false;
    if (/Safari/.test(ua) && !/Chrome|Chromium|Edg|OPR\//.test(ua)) return false;
    try {
      const el = document.createElement("div");
      el.style.backdropFilter = "url(#lg-probe)";
      return el.style.backdropFilter.includes("url");
    } catch (_) {
      return false;
    }
  }

  const canRefract = supportsBackdropSvg();

  function convexSquircle(x) {
    x = Math.min(1, Math.max(0, x));
    return Math.pow(1 - Math.pow(1 - x, 4), 0.25);
  }

  function displacement1D(thickness, bezel, ior, samples) {
    const eta = 1 / ior;
    const out = new Float32Array(samples);
    for (let i = 0; i < samples; i++) {
      const x = i / samples;
      const y = convexSquircle(x);
      const dx = x < 1 ? 1e-4 : -1e-4;
      const y2 = convexSquircle(Math.max(0, Math.min(1, x + dx)));
      const deriv = (y2 - y) / dx;
      const mag = Math.hypot(deriv, 1);
      const nx = -deriv / mag;
      const ny = -1 / mag;
      const dot = ny;
      const k = 1 - eta * eta * (1 - dot * dot);
      if (k < 0) {
        out[i] = 0;
        continue;
      }
      const ks = Math.sqrt(k);
      const rx = -(eta * dot + ks) * nx;
      const ry = eta - (eta * dot + ks) * ny;
      const remain = y * bezel + thickness;
      out[i] = ry !== 0 ? (rx * remain) / ry : 0;
    }
    return out;
  }

  function map2D(w, h, radius, bezel, table, maxDisp) {
    const data = new ImageData(w, h);
    const px = data.data;
    for (let i = 0; i < px.length; i += 4) {
      px[i] = 128;
      px[i + 1] = 128;
      px[i + 2] = 0;
      px[i + 3] = 255;
    }

    const r2 = radius * radius;
    const r2o = (radius + 1) * (radius + 1);
    const r2i = Math.max(0, (radius - bezel) * (radius - bezel));
    const midW = w - radius * 2;
    const midH = h - radius * 2;
    const n = table.length;
    const invMax = maxDisp > 0 ? 1 / maxDisp : 0;

    for (let y1 = 0; y1 < h; y1++) {
      for (let x1 = 0; x1 < w; x1++) {
        const left = x1 < radius;
        const right = x1 >= w - radius;
        const top = y1 < radius;
        const bottom = y1 >= h - radius;
        const x = left ? x1 - radius : right ? x1 - radius - midW : 0;
        const y = top ? y1 - radius : bottom ? y1 - radius - midH : 0;
        const d2 = x * x + y * y;
        if (d2 > r2o || d2 < r2i) continue;
        const dist = Math.sqrt(d2);
        const fromSide = radius - dist;
        const opacity =
          d2 < r2
            ? 1
            : 1 - (dist - radius) / (Math.sqrt(r2o) - radius);
        const cos = dist > 0 ? x / dist : 0;
        const sin = dist > 0 ? y / dist : 0;
        const ratio = Math.max(0, Math.min(1, fromSide / bezel));
        const sample = table[Math.min(n - 1, Math.max(0, Math.floor(ratio * n)))] || 0;
        const dX = -cos * sample * invMax;
        const dY = -sin * sample * invMax;
        const idx = (y1 * w + x1) * 4;
        px[idx] = Math.max(0, Math.min(255, 128 + dX * 127 * opacity));
        px[idx + 1] = Math.max(0, Math.min(255, 128 + dY * 127 * opacity));
      }
    }
    return data;
  }

  function specular2D(w, h, radius) {
    const data = new ImageData(w, h);
    const px = data.data;
    const vx = Math.cos(Math.PI / 3);
    const vy = Math.sin(Math.PI / 3);
    const thick = 1.6;
    const r2 = radius * radius;
    const r2o = (radius + 1) * (radius + 1);
    const r2i = Math.max(0, (radius - thick) * (radius - thick));
    const midW = w - radius * 2;
    const midH = h - radius * 2;

    for (let y1 = 0; y1 < h; y1++) {
      for (let x1 = 0; x1 < w; x1++) {
        const left = x1 < radius;
        const right = x1 >= w - radius;
        const top = y1 < radius;
        const bottom = y1 >= h - radius;
        const x = left ? x1 - radius : right ? x1 - radius - midW : 0;
        const y = top ? y1 - radius : bottom ? y1 - radius - midH : 0;
        const d2 = x * x + y * y;
        if (d2 > r2o || d2 < r2i) continue;
        const dist = Math.sqrt(d2);
        const fromSide = radius - dist;
        const opacity =
          d2 < r2 ? 1 : 1 - (dist - radius) / (Math.sqrt(r2o) - radius);
        const cos = dist > 0 ? x / dist : 0;
        const sin = dist > 0 ? -y / dist : 0;
        const dot = Math.abs(cos * vx + sin * vy);
        const edge = Math.max(0, Math.min(1, fromSide / thick));
        const fall = Math.sqrt(1 - (1 - edge) * (1 - edge));
        const c = Math.min(255, 255 * dot * fall);
        const a = Math.min(255, c * dot * fall * opacity);
        const idx = (y1 * w + x1) * 4;
        px[idx] = c;
        px[idx + 1] = c;
        px[idx + 2] = c;
        px[idx + 3] = a;
      }
    }
    return data;
  }

  function toUrl(imageData) {
    const c = document.createElement("canvas");
    c.width = imageData.width;
    c.height = imageData.height;
    c.getContext("2d").putImageData(imageData, 0, 0);
    return c.toDataURL();
  }

  function ensureDefs() {
    if (defsHost) return defsHost;
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("width", "0");
    svg.setAttribute("height", "0");
    svg.setAttribute("aria-hidden", "true");
    svg.style.position = "absolute";
    svg.style.overflow = "hidden";
    defsHost = document.createElementNS(NS, "defs");
    svg.appendChild(defsHost);
    document.body.appendChild(svg);
    return defsHost;
  }

  function el(name, attrs) {
    const node = document.createElementNS(NS, name);
    for (const k in attrs) node.setAttribute(k, attrs[k]);
    return node;
  }

  function buildFilter(id, w, h) {
    const filter = el("filter", {
      id,
      x: "0",
      y: "0",
      width: "100%",
      height: "100%",
      "color-interpolation-filters": "sRGB",
    });
    const blur = el("feGaussianBlur", {
      id: id + "-blur",
      in: "SourceGraphic",
      stdDeviation: "0.6",
      result: "blurred",
    });
    const dispImg = el("feImage", {
      id: id + "-disp",
      x: "0",
      y: "0",
      width: String(w),
      height: String(h),
      result: "displacement_map",
      preserveAspectRatio: "none",
    });
    const disp = el("feDisplacementMap", {
      id: id + "-map",
      in: "blurred",
      in2: "displacement_map",
      scale: "40",
      xChannelSelector: "R",
      yChannelSelector: "G",
      result: "displaced",
    });
    const sat = el("feColorMatrix", {
      in: "displaced",
      type: "saturate",
      values: "1.35",
      result: "displaced_saturated",
    });
    const specImg = el("feImage", {
      id: id + "-spec",
      x: "0",
      y: "0",
      width: String(w),
      height: String(h),
      result: "specular_layer",
      preserveAspectRatio: "none",
    });
    const fade = el("feComponentTransfer", {
      in: "specular_layer",
      result: "specular_faded",
    });
    const fn = el("feFuncA", {
      id: id + "-alpha",
      type: "linear",
      slope: "0.45",
    });
    fade.appendChild(fn);
    const blend = el("feBlend", {
      in: "specular_faded",
      in2: "displaced_saturated",
      mode: "screen",
    });
    filter.append(blur, dispImg, disp, sat, specImg, fade, blend);
    ensureDefs().appendChild(filter);
    return { filter, dispImg, specImg, disp, blur, fn };
  }

  function resolveRadius(node, w, h, override) {
    if (override != null) return override;
    const raw = getComputedStyle(node).borderTopLeftRadius || "0px";
    const v = parseFloat(raw) || 0;
    if (raw.trim().endsWith("%")) return (v / 100) * Math.min(w, h);
    return v;
  }

  function attach(node, opts) {
    const o = Object.assign(
      {
        bezel: 28,
        thickness: 90,
        ior: 1.5,
        scale: 1,
        specular: 0.45,
        blur: 0.6,
        radius: null,
        fallbackBlur: 18,
      },
      opts
    );

    if (!canRefract) {
      const frost = "blur(" + o.fallbackBlur + "px) saturate(1.45)";
      node.style.backdropFilter = frost;
      node.style.webkitBackdropFilter = frost;
      node.classList.add("glass-fallback");
      return { supported: false, refresh: function () {}, destroy: function () {} };
    }

    const id = "lg-" + ++uid;
    const parts = buildFilter(id, 4, 4);

    function refresh() {
      const w = Math.max(8, Math.round(node.offsetWidth));
      const h = Math.max(8, Math.round(node.offsetHeight));
      if (!w || !h) return;
      const mapW = Math.min(w, 560);
      const mapH = Math.max(8, Math.round((h / w) * mapW));
      const radius = Math.min(resolveRadius(node, mapW, mapH, o.radius), mapW / 2, mapH / 2);
      const bezel = Math.min(o.bezel, radius - 1);
      const table = displacement1D(o.thickness, bezel, o.ior, 128);
      let maxDisp = 0;
      for (let i = 0; i < table.length; i++) maxDisp = Math.max(maxDisp, Math.abs(table[i]));
      const disp = map2D(mapW, mapH, radius, bezel, table, maxDisp || 1);
      const spec = specular2D(mapW, mapH, radius);
      parts.dispImg.setAttribute("href", toUrl(disp));
      parts.dispImg.setAttribute("width", mapW);
      parts.dispImg.setAttribute("height", mapH);
      parts.specImg.setAttribute("href", toUrl(spec));
      parts.specImg.setAttribute("width", mapW);
      parts.specImg.setAttribute("height", mapH);
      parts.disp.setAttribute("scale", String((maxDisp || 40) * o.scale));
      parts.blur.setAttribute("stdDeviation", String(o.blur));
      parts.fn.setAttribute("slope", String(o.specular));
    }

    refresh();
    node.style.backdropFilter = "url(#" + id + ")";
    node.style.webkitBackdropFilter = "url(#" + id + ")";

    let t = null;
    const ro = new ResizeObserver(function () {
      clearTimeout(t);
      t = setTimeout(refresh, 80);
    });
    ro.observe(node);

    return {
      supported: true,
      refresh: refresh,
      destroy: function () {
        ro.disconnect();
        clearTimeout(t);
        parts.filter.remove();
        node.style.backdropFilter = "";
      },
    };
  }

  global.liquidGlass = { attach: attach, supported: canRefract };
})(window);

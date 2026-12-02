// Puente de la plataforma para el Formulario de reuniones (se inyecta al final
// del HTML de GitHub Pages; ver app/api/sdr/formulario-reunion/route.ts y
// CLAUDE.md → "Formulario de reuniones"). No cambia el envío al Apps Script.
//  1. Deja elegido al SDR de la sesión como responsable.
//  2. No deja registrar (ni mover) una reunión en un feriado nacional del país
//     elegido; los feriados regionales y días de baja actividad avisan y se
//     confirman con un segundo clic.
//  3. Reemplaza el resumen para WhatsApp por el formato con contexto: se muestra
//     al tiro con los datos del formulario y la plataforma lo completa con IA.
(function () {
  var CFG = window.__BE_FORM || {};
  var HOLIDAYS = CFG.holidays || [];

  function norm(s) {
    return String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
  }
  function tom(id) {
    try { return typeof tomInstances !== "undefined" ? tomInstances[id] : null; } catch (e) { return null; }
  }

  // ── 1. SDR de la sesión ────────────────────────────────────────────────
  function pickSdr(ts, want) {
    if (!ts || !ts.options) return;
    var keys = Object.keys(ts.options);
    var w = norm(want), wt = w.split(" "), hit = null;
    keys.forEach(function (k) { if (!hit && norm(k) === w) hit = k; });
    if (!hit) {
      var c = keys.filter(function (k) { var t = norm(k).split(" "); return t[0] === wt[0] && wt.slice(1).some(function (x) { return t.indexOf(x) > 0; }); });
      if (c.length === 1) hit = c[0];
    }
    if (!hit) {
      var f = keys.filter(function (k) { return norm(k).split(" ")[0] === wt[0]; });
      if (f.length === 1) hit = f[0];
    }
    if (hit && !ts.getValue()) ts.setValue(hit);
  }
  if (CFG.sdrName) {
    var tries = 0, iv = setInterval(function () {
      tries++;
      var s = tom("s-sdr");
      if (s && Object.keys(s.options).length) {
        pickSdr(s, CFG.sdrName);
        pickSdr(tom("edit-sdr-select"), CFG.sdrName);
        clearInterval(iv);
      }
      if (tries > 120) clearInterval(iv);
    }, 250);
  }

  // ── 1b. Agendar desde la ficha del Dashboard SDR ──────────────────────
  // (30-nov-2026) Con datos de la empresa y el contacto (CFG.prefill) abre
  // «Registrar reunión nueva» con los campos completos; el SDR revisa, elige
  // fecha, hora y origen, y envía como siempre. Solo completa campos vacíos.
  function pickOption(ts, wants) {
    if (!ts || !ts.options) return false;
    var keys = Object.keys(ts.options).filter(function (k) { return k; });
    for (var i = 0; i < wants.length; i++) {
      var w = norm(wants[i]).replace(/\b(s\.?a\.?|spa|ltda)\b/g, "").trim();
      if (!w) continue;
      var hit = keys.filter(function (k) { return norm(k) === w; })[0]
        || keys.filter(function (k) { var n = norm(k); return n.length >= 3 && (n.indexOf(w) === 0 || w.indexOf(n) === 0); })[0]
        || keys.filter(function (k) { var n = norm(k).replace(/ /g, ""); return n === w.replace(/ /g, ""); })[0];
      if (hit) { if (!ts.getValue()) ts.setValue(hit); return true; }
    }
    return false;
  }
  function setInput(name, value) {
    var el = document.querySelector('#mode-new [name="' + name + '"]');
    if (!el || !value || el.value) return;
    el.value = value;
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }
  var PF = CFG.prefill;
  if (PF) {
    var ptries = 0, piv = setInterval(function () {
      ptries++;
      var c = tom("s-cliente");
      if (c && Object.keys(c.options).length) {
        clearInterval(piv);
        if (typeof setMode === "function") setMode("new");
        setInput("empresa", PF.empresa);
        setInput("contactos", PF.contacto);
        setInput("cargo", PF.cargo);
        setInput("linkedin_contacto", PF.linkedin);
        setInput("correo", PF.correo);
        setInput("telefono", PF.telefono);
        pickOption(c, PF.clientes || []);
        if (PF.pais) pickOption(tom("s-pais"), [PF.pais]);
        if (PF.industria) pickOption(tom("s-industria"), [PF.industria]);
      }
      if (ptries > 120) clearInterval(piv);
    }, 250);
  }

  // ── 2. Feriados ────────────────────────────────────────────────────────
  // "25/11/2026" → "2026-11-25"
  function isoOf(dmy) {
    var m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(String(dmy || "").trim());
    return m ? m[3] + "-" + ("0" + m[2]).slice(-2) + "-" + ("0" + m[1]).slice(-2) : null;
  }
  // Feriado más importante de ese día en ese país (nacional > regional > baja).
  var RANK = { national: 3, regional: 2, low: 1 };
  function holidayOn(dmy, country) {
    var iso = isoOf(dmy), c = norm(country);
    if (!iso || !c) return null;
    var best = null;
    HOLIDAYS.forEach(function (h) {
      if (h.d === iso && norm(h.c) === c && (!best || RANK[h.k] > RANK[best.k])) best = h;
    });
    return best;
  }
  function holidayText(h, dmy) {
    if (h.k === "national") return "⛔ El " + dmy + " es feriado en " + h.c + " (" + h.n + "). Elige otro día para la reunión.";
    if (h.k === "regional") return "⚠️ El " + dmy + " es feriado regional en " + h.c + " (" + h.n + (h.r ? ": " + h.r : "") + "). Revisa que la empresa no esté en esa zona.";
    return "⚠️ El " + dmy + " es un día de baja actividad en " + h.c + " (" + h.n + ").";
  }

  // Aviso bajo "Fecha de la Reunión" en el registro nuevo.
  var note = document.createElement("div");
  note.id = "be-holiday-note";
  note.style.cssText = "display:none;margin-top:6px;font-size:12.5px;line-height:1.4;border-radius:8px;padding:8px 10px;";
  var fpInput = document.getElementById("fp-reunion");
  var fpField = fpInput && fpInput.closest(".field");
  if (fpField) fpField.appendChild(note);

  function currentCountry() {
    var t = tom("s-pais");
    return t ? t.getValue() : (document.getElementById("s-pais") || {}).value;
  }
  var confirmedKey = null; // feriado regional / baja ya avisado (segundo clic = registrar)
  function refreshNote() {
    var dmy = fpInput ? fpInput.value : "";
    var h = holidayOn(dmy, currentCountry());
    confirmedKey = null;
    if (!h) { note.style.display = "none"; return; }
    note.textContent = holidayText(h, dmy);
    var block = h.k === "national";
    note.style.display = "block";
    note.style.background = block ? "rgba(239,68,68,.12)" : "rgba(245,158,11,.12)";
    note.style.border = "1px solid " + (block ? "rgba(239,68,68,.5)" : "rgba(245,158,11,.5)");
    note.style.color = block ? "#fca5a5" : "#fcd34d";
  }
  document.addEventListener("change", function (e) {
    var id = e.target && e.target.id;
    if (id === "fp-reunion" || id === "s-pais") refreshNote();
  });
  if (fpInput) fpInput.addEventListener("input", refreshNote);

  // Validación del registro nuevo: la del formulario + feriados.
  var origValidate = window.validate;
  window.validate = function () {
    var ok = origValidate();
    if (!ok) return false;
    var dmy = fpInput ? fpInput.value : "";
    var h = holidayOn(dmy, currentCountry());
    if (!h) return true;
    refreshNote();
    var key = dmy + "|" + norm(currentCountry());
    if (h.k === "national") {
      note.scrollIntoView({ behavior: "smooth", block: "center" });
      showToast("toast", "fail", holidayText(h, dmy));
      return false;
    }
    if (confirmedKey === key) return true;
    confirmedKey = key;
    showToast("toast", "fail", holidayText(h, dmy) + " Si está correcto, presiona Registrar de nuevo.");
    return false;
  };

  // Actualizar reunión: no se puede mover a un feriado nacional.
  var origUpdate = window.updateMeeting;
  window.updateMeeting = function (idx, rowNum) {
    var input = document.getElementById("fp-edit-" + idx);
    var status = document.getElementById("ust-" + idx);
    var meeting = (typeof allMeetings !== "undefined" ? allMeetings : []).find(function (m) { return m.row === rowNum; });
    var h = input && meeting ? holidayOn(input.value, meeting.pais) : null;
    if (h && h.k === "national") {
      if (status) { status.textContent = holidayText(h, input.value); status.className = "update-status fail"; }
      return;
    }
    return origUpdate(idx, rowNum);
  };

  // ── 3. Resumen para WhatsApp ──────────────────────────────────────────
  function horaLabel(h) {
    var p = String(h || "").split(":").map(Number);
    if (isNaN(p[0])) return h || "";
    var suf = p[0] < 12 ? "AM" : "PM";
    var h12 = p[0] > 12 ? p[0] - 12 : p[0] === 0 ? 12 : p[0];
    return ("0" + h12).slice(-2) + ":" + ("0" + (p[1] || 0)).slice(-2) + " " + suf;
  }
  // Teléfono legible: Chile +56 9 XXXX XXXX; el resto como venga.
  function phoneLabel(t) {
    var raw = String(t || "").trim();
    var d = raw.replace(/\D/g, "");
    if (/^569\d{8}$/.test(d)) return "+56 9 " + d.slice(3, 7) + " " + d.slice(7);
    if (/^9\d{8}$/.test(d) && norm(lastData && lastData.pais) === "chile") return "+56 9 " + d.slice(1, 5) + " " + d.slice(5);
    return raw;
  }

  var lastData = null, lastAi = null, reqId = 0;
  // "07/12/2026" → "Lunes 07/12/2026"
  var DAYS = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];
  function dateLabel(dmy) {
    var m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(String(dmy || "").trim());
    if (!m) return dmy || "-";
    var d = new Date(+m[3], +m[2] - 1, +m[1]);
    return DAYS[d.getDay()] + " " + ("0" + m[1]).slice(-2) + "/" + ("0" + m[2]).slice(-2) + "/" + m[3];
  }
  function section(L, title, items) {
    if (!items || !items.length) return;
    L.push(""); L.push(title);
    items.forEach(function (b) { L.push("• " + b); });
  }

  // Formato del mensaje (nov-2026, pedido de BullsEye): datos de la reunión,
  // contexto de la cuenta, sobre el contacto, resumen y recomendaciones.
  // "linkedin.com/in/x/?utm=…" → "https://www.linkedin.com/in/x"
  function linkedinLabel(url) {
    var u = String(url || "").trim();
    if (!u) return "";
    if (!/^https?:\/\//i.test(u)) u = "https://" + u.replace(/^\/+/, "");
    return u.split(/[?#]/)[0].replace(/\/+$/, "");
  }

  function compose(data, ai) {
    ai = ai || {};
    var L = ["🎯 Nueva reunión agendada!!", ""];
    L.push("🏢 " + (ai.empresa || data.empresa || "-"));
    L.push("🌎 " + (data.pais || "-"));
    L.push("👤 " + (ai.contacto || data.contactos || "-"));
    L.push("💼 " + (ai.cargo || data.cargo || "-"));
    // Perfil de LinkedIn del contacto, debajo del cargo (pedido de BullsEye 2-dic-2026).
    var li = linkedinLabel(data.linkedin_contacto);
    if (li) L.push("🔗 " + li);
    var when = dateLabel(data.fecha_reunion);
    // Hora del país del prospecto; se aclara solo si no es Chile.
    if (data.hora) when += " — " + horaLabel(data.hora) + (data.pais && norm(data.pais) !== "chile" ? " (hora " + data.pais + ")" : "");
    L.push("📅 " + when);
    if (data.correo && data.correo.trim()) L.push("✉️ " + data.correo.trim());
    if (data.telefono && data.telefono.trim()) L.push("📞 " + phoneLabel(data.telefono));
    section(L, "🔎 Contexto de la cuenta", ai.contexto_cuenta);
    section(L, "👤 Sobre el contacto", ai.sobre_contacto);
    var resumen = ai.resumen || (data.comentario || "").trim();
    if (resumen) { L.push(""); L.push("💬 Resumen"); L.push(resumen); }
    section(L, "✅ Recomendaciones para la reunión", ai.recomendaciones);
    return L.join("\n");
  }

  // Línea de estado de la IA, sobre el resumen.
  var aiStatus = document.createElement("div");
  aiStatus.style.cssText = "margin:0 0 10px;font-size:12.5px;line-height:1.4;";
  var box = document.getElementById("summary-box");
  if (box && box.parentNode) box.parentNode.insertBefore(aiStatus, box);
  function setStatus(kind, text) {
    aiStatus.textContent = text;
    aiStatus.style.color = kind === "ok" ? "#6ee7b7" : kind === "fail" ? "#fcd34d" : "#7dd3fc";
  }

  // Asunto para el correo (pedido de BullsEye 2-dic-2026): los SDR también
  // envían el resumen por correo. «Nueva reunión agendada: <cliente> / <empresa>
  // – <fecha y hora>», con botón para copiarlo.
  function subjectFor(data, ai) {
    ai = ai || {};
    var when = dateLabel(data.fecha_reunion);
    if (data.hora) when += ", " + horaLabel(data.hora) + (data.pais && norm(data.pais) !== "chile" ? " (hora " + data.pais + ")" : "");
    var who = [data.cliente, ai.empresa || data.empresa].filter(function (x) { return x && String(x).trim(); }).join(" / ");
    return "Nueva reunión agendada: " + who + " – " + when;
  }
  var subjBox = document.createElement("div");
  subjBox.style.cssText = "display:none;margin:0 0 12px;padding:10px 12px;border-radius:10px;border:1px solid rgba(125,211,252,.35);background:rgba(125,211,252,.06);font-size:13px;line-height:1.45;";
  var subjLabel = document.createElement("div");
  subjLabel.textContent = "✉️ Asunto para el correo";
  subjLabel.style.cssText = "font-size:11.5px;opacity:.75;margin-bottom:4px;";
  var subjText = document.createElement("div");
  subjText.style.cssText = "font-weight:600;word-break:break-word;";
  var subjBtn = document.createElement("button");
  subjBtn.type = "button";
  subjBtn.className = "btn-outline";
  subjBtn.textContent = "📋 Copiar asunto";
  subjBtn.style.cssText = "margin-top:8px;";
  subjBtn.addEventListener("click", function () {
    var t = subjText.textContent;
    var done = function () { subjBtn.textContent = "✅ Asunto copiado"; setTimeout(function () { subjBtn.textContent = "📋 Copiar asunto"; }, 2000); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(done, function () { subjBtn.textContent = "⚠️ Cópialo a mano"; });
    else subjBtn.textContent = "⚠️ Cópialo a mano";
  });
  subjBox.appendChild(subjLabel); subjBox.appendChild(subjText); subjBox.appendChild(subjBtn);
  if (box && box.parentNode) box.parentNode.insertBefore(subjBox, aiStatus);
  function setSubject(data, ai) {
    if (!data) { subjBox.style.display = "none"; return; }
    subjText.textContent = subjectFor(data, ai);
    subjBox.style.display = "";
  }

  // Botón «Copiar resumen» del formulario: queda bloqueado mientras la IA
  // completa el mensaje, para que no se envíe la versión básica al cliente
  // (30-nov-2026: los SDR copiaban antes de que terminara).
  var copyBtn = document.querySelector('button[onclick^="copySummary"]');
  var retryBtn = document.createElement("button");
  retryBtn.type = "button";
  retryBtn.className = copyBtn ? copyBtn.className : "btn-outline";
  retryBtn.textContent = "🔄 Reintentar con IA";
  retryBtn.style.display = "none";
  if (copyBtn && copyBtn.parentNode) copyBtn.parentNode.insertBefore(retryBtn, copyBtn.nextSibling);
  function setCopy(state) {
    if (!copyBtn) return;
    copyBtn.disabled = state === "wait";
    copyBtn.style.opacity = state === "wait" ? "0.5" : "";
    copyBtn.style.cursor = state === "wait" ? "not-allowed" : "";
    copyBtn.textContent = state === "wait" ? "⏳ Preparando el resumen con IA…" : state === "basic" ? "📋 Copiar resumen básico" : "📋 Copiar resumen";
    retryBtn.style.display = state === "basic" ? "" : "none";
  }

  var waitTimer = null;
  function stopTimer() { if (waitTimer) { clearInterval(waitTimer); waitTimer = null; } }
  function askAi() {
    if (!lastData || !window.parent || window.parent === window) return;
    var id = ++reqId, started = Date.now();
    setCopy("wait");
    var msg = "✨ Completando con IA: contexto de la cuenta, sobre el contacto y recomendaciones (suele tardar 30–90 s). No copies el mensaje todavía.";
    setStatus("wait", msg);
    stopTimer();
    waitTimer = setInterval(function () {
      if (id !== reqId) return stopTimer();
      setStatus("wait", msg + " · " + Math.round((Date.now() - started) / 1000) + " s");
    }, 1000);
    // Al parent no viajan el correo ni el teléfono del prospecto.
    window.parent.postMessage({
      type: "be-form:summary", id: id,
      data: {
        cliente: lastData.cliente, empresa: lastData.empresa, pais: lastData.pais, contacto: lastData.contactos,
        cargo: lastData.cargo, origen: lastData.origen, industria: lastData.industria, comentario: lastData.comentario,
        fecha_reunion: lastData.fecha_reunion,
      },
    }, "*");
  }
  retryBtn.addEventListener("click", askAi);

  var origShowSummary = window.showSummary;
  window.showSummary = function (data) {
    origShowSummary(data);
    lastData = data; lastAi = null;
    document.getElementById("summary-box").textContent = compose(data);
    setSubject(data);
    askAi();
  };

  window.addEventListener("message", function (e) {
    if (e.source !== window.parent) return;
    var m = e.data || {};
    if (m.type !== "be-form:summary-result" || m.id !== reqId || !lastData) return;
    stopTimer();
    if (m.ai) {
      lastAi = m.ai;
      document.getElementById("summary-box").textContent = compose(lastData, lastAi);
      setSubject(lastData, lastAi);
      setStatus("ok", "✅ Resumen completado con IA. Revísalo antes de enviarlo al cliente.");
      setCopy("ok");
    } else {
      setStatus("fail", "⚠️ No se pudo completar con IA (" + (m.error || "error") + "). Prueba «Reintentar con IA»; si vuelve a fallar, puedes copiar el resumen básico.");
      setCopy("basic");
    }
  });

  // "Registrar otra" limpia el estado.
  var origReset = window.resetForm;
  window.resetForm = function () {
    reqId++; lastData = null; lastAi = null; setStatus("", ""); setSubject(null); stopTimer(); setCopy("ok");
    note.style.display = "none"; confirmedKey = null;
    return origReset();
  };
})();

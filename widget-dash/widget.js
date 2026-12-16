// Mini Dashboard de Cuentas: gasto diario del periodo de nómina, gastos e ingresos por categoría, totales.
// Los datos los escribe una tarea programada en data.json (feed), cada hora.
const FULL = { maxWidth: "infinity", maxHeight: "infinity" };
const P = (light, dark) => ({ light, dark });
const GROUND = P("#FFFFFF", "#1C1C1E"), INK = P("#1A1A1A", "#F2F2F2"), GRAY = P("#1A1A1AB3", "#F2F2F2B3"), MUTED = P("#1A1A1A9E", "#F2F2F28C");
const RED = P("#C0392B", "#FF7A6E"), GREEN = P("#2E7D32", "#6CCB73");
const RED_BG = P("#F8E7E5", "#3A2321"), GREEN_BG = P("#E7F2E8", "#1F3323"), TRACK = P("#1A1A1A1F", "#F2F2F22B");
const CAP = 175; // como en la app: una barra no sube de 175 €
const DAY = 86400000, HOUR = 3600000;
const LEFT = { maxWidth: "infinity", frameAlign: "leading" };
const num = v => (typeof v === "number" && isFinite(v) ? v : 0);
const txt = v => (typeof v === "string" ? v.trim() : "");
const t = (s, font, weight, o = {}) => Text(String(s), { font, weight, color: INK, lineLimit: 1, ...o });
const gray = (s, font = 13, o = {}) => t(s, font, "regular", { color: GRAY, ...o });
const eur = (v, locale) => new Intl.NumberFormat(locale || "es-ES", { maximumFractionDigits: 0 }).format(Math.round(num(v))) + " €";
const monthOf = (iso, locale) => { const d = Date.parse(txt(iso) + "T12:00:00Z"); return isNaN(d) ? "" : new Intl.DateTimeFormat(locale || "es-ES", { month: "short", timeZone: "UTC" }).format(new Date(d)).replace(".", ""); };
const dayN = (iso, i) => { const d = Date.parse(txt(iso) + "T12:00:00Z"); return isNaN(d) ? String(i + 1) : String(new Date(d + i * DAY).getUTCDate()); };

// Gasto diario: barras rojas (gasto) y verdes (ingreso), cortadas a 175 €, con 3 fechas debajo
function dayChart(s, h, locale) {
  const n = Math.max(s.gasto.length, s.ingreso.length);
  const data = [];
  for (let i = 0; i < n; i++) {
    const x = dayN(s.desde, i);
    data.push({ x, y: Math.min(num(s.gasto[i]), CAP), series: "Gasto", color: RED });
    if (num(s.ingreso[i]) > 0) data.push({ x, y: Math.min(num(s.ingreso[i]), CAP), series: "Ingreso", color: GREEN });
  }
  const marks = n ? [0, Math.floor((n - 1) / 2), n - 1] : [];
  return VStack({ spacing: 4, maxWidth: "infinity" },
    Chart({ type: "bar", data, xAxis: false, yAxis: false, legend: false, domain: [0, CAP], barRadius: "capsule", barWidth: 0.5, height: h, maxWidth: "infinity", privacy: true, label: "Gasto diario" }),
    HStack({ spacing: 0, maxWidth: "infinity" }, marks.map((m, k) => t(dayN(s.desde, m), 13, "regular", { color: MUTED, monospacedDigit: true, maxWidth: "infinity", frameAlign: k === 0 ? "leading" : k === 1 ? "center" : "trailing" }))));
}

// Categorías: nombre e importe, y una barra que llena su parte
const catRow = (x, color, w, max, h, locale, plus) => VStack({ align: "leading", spacing: 3, height: h, maxWidth: "infinity", frameAlign: "leading" },
  HStack({ spacing: 6, maxWidth: "infinity" }, t(x.c, 13, "regular", { color: GRAY, maxWidth: "infinity", frameAlign: "leading" }), t((plus ? "+" : "") + eur(x.v, locale), 13, "semibold", { color: plus ? GREEN : INK, monospacedDigit: true, fixedSize: true, privacy: true })),
  ZStack({ align: "leading", width: w, height: 5 }, Capsule({ fill: TRACK, width: w, height: 5 }), Capsule({ fill: color, width: Math.max(5, w * num(x.v) / max), height: 5, privacy: true })));
// Todas las categorías (gastos en rojo, luego ingresos en verde) en una lista con páginas
const catList = (s, title, w, h, locale, age) => {
  const mg = Math.max(1, ...s.gastos.map(x => num(x.v))), mi = Math.max(1, ...s.ingresos.map(x => num(x.v)));
  return List({ id: "cats", spacing: 0 }, Header({ height: 24 }, age || t(title, 13, "semibold", { color: GRAY, maxWidth: "infinity", frameAlign: "leading" })),
    s.gastos.map(x => catRow(x, RED, w, mg, h, locale, false)), s.ingresos.map(x => catRow(x, GREEN, w, mi, h, locale, true)));
};
// Columna de una clase: título con su total y todas sus filas
const catBlock = (title, total, list, color, w, pitch, locale) => {
  const max = Math.max(1, ...list.map(x => num(x.v)));
  return VStack({ align: "leading", spacing: 6, width: w, frameAlign: "topLeading" },
    HStack({ spacing: 6, width: w, align: "baseline" }, t(title, 15, "regular", { color: GRAY, maxWidth: "infinity", frameAlign: "leading" }), t(eur(total, locale), 15, "bold", { color, monospacedDigit: true, fixedSize: true, privacy: true })),
    list.length ? VStack({ align: "leading", spacing: 0, width: w }, list.map(x => catRow(x, color, w, max, pitch, locale, false))) : gray("Nada aún", 13));
};

// Totales: caja verde y caja roja
const totBox = (label, v, color, bg, h, locale) => VStack({ align: "leading", spacing: 2, height: h, padding: { horizontal: 12 }, maxWidth: "infinity", frameAlign: "leading", background: bg, cornerRadius: 14 },
  t(label, 13, "regular", { color: GRAY }), t(eur(v, locale), 20, "bold", { color, contentTransition: "numericText", privacy: true, minScale: 0.8 }));

widget = {
  layout: 2,
  initialState: { at: 0, desde: "", gasto: [], ingreso: [], gastos: [], ingresos: [], tin: 0, tout: 0 },
  refreshMinutes: 30,
  async load(ctx) {
    const d = storage.get("data", null), s = ctx.state;
    const at = d && typeof d.at === "string" ? Date.parse(d.at) : NaN;
    const nums = a => (Array.isArray(a) ? a.map(num).slice(0, 31) : []);
    const cats = a => (Array.isArray(a) ? a : []).filter(x => x && txt(x.c)).map(x => ({ c: txt(x.c), v: num(x.v) })).slice(0, 6);
    s.at = isNaN(at) ? 0 : at;
    s.desde = d ? txt(d.desde) : "";
    s.gasto = d ? nums(d.gasto) : []; s.ingreso = d ? nums(d.ingreso) : [];
    s.gastos = d ? cats(d.gastos) : []; s.ingresos = d ? cats(d.ingresos) : [];
    s.tin = d ? num(d.tin) : 0; s.tout = d ? num(d.tout) : 0;
  },
  render(ctx) {
    const s = ctx.state, f = ctx.family, L = ctx.locale, W = ctx.width - 40;
    const root = { containerBackground: { linear: [GROUND, GROUND] }, tint: RED, color: INK, design: "rounded", lineGap: 3, padding: 4, ...FULL, align: "leading", spacing: 0 };
    const mes = monthOf(s.desde, L);
    const old = s.at > 0 && ctx.now - s.at > 2 * HOUR;
    const head = (label, z) => HStack({ spacing: 6, height: z * 1.3, maxWidth: "infinity" },
      t(label, z, "semibold", { maxWidth: "infinity", frameAlign: "leading" }),
      old ? Text({ date: s.at, style: "relative", font: 13, color: MUTED, lineLimit: 1, fixedSize: true }) : null);

    if (!s.at) {
      return VStack({ ...root, spacing: 6 }, t("Cuentas", 15, "semibold"), Spacer({ minLength: 0 }),
        Icon("chart-bar", { font: f === "small" || f === "medium" ? 28 : 48, style: "duotone", color: RED, fill: GREEN, label: "Gráfico de gastos" }),
        t("Sin datos", 17, "bold"), gray("En una hora", 13));
    }

    const age = old ? Text({ date: s.at, style: "relative", font: 13, color: MUTED, lineLimit: 1, maxWidth: "infinity", frameAlign: "leading" }) : null;
    if (f === "small") {
      return VStack({ ...root, spacing: 2 },
        HStack({ spacing: 6, height: 34, ...LEFT }, t(eur(s.tout, L), 28, "bold", { color: RED, contentTransition: "numericText", accentable: true, privacy: true, minScale: 0.7, maxWidth: "infinity", frameAlign: "leading" })),
        catList(s, "Gastos", ctx.width - 40 - 8, Math.floor((ctx.height - 40 - 8 - 36 - 24) / 2), L, age));
    }

    if (f === "medium") {
      const lw = 96;
      return HStack({ ...root, spacing: 16, align: "top" },
        VStack({ align: "leading", spacing: 0, width: lw, maxHeight: "infinity", frameAlign: "topLeading" },
          gray("Ingresos", 15), t(eur(s.tin, L), 20, "bold", { color: GREEN, privacy: true, minScale: 0.7 }),
          Spacer({ minLength: 6 }),
          gray("Gastos", 15), t(eur(s.tout, L), 20, "bold", { color: RED, accentable: true, privacy: true, minScale: 0.7 }),
          age),
        VStack({ align: "leading", spacing: 0, maxWidth: "infinity", maxHeight: "infinity" },
          catList(s, mes ? "Categorías" : "Categorías", ctx.width - 40 - 8 - lw - 16, Math.floor((ctx.height - 40 - 8 - 24) / 3), L)));
    }

    // large, extraLarge y extraWide: gráfico arriba, dos columnas de categorías con su total
    const xl = f === "extraLarge", wide = ctx.width > 500;
    const H = ctx.height - 48, pitch = 26;
    const colH = 22 + 6 * pitch;
    const cats = (cw) => HStack({ spacing: 16, align: "top", ...LEFT },
      catBlock("Ingresos", s.tin, s.ingresos, GREEN, cw, pitch, L),
      catBlock("Gastos", s.tout, s.gastos, RED, cw, pitch, L));
    const spent = s.gasto.reduce((k, v, i) => (num(v) > 0 || num(s.ingreso[i]) > 0 ? i + 1 : k), 0);
    const ecw = (wide ? (ctx.width - 48 - 24) / 2 : ctx.width - 48 - 16) / 2;
    const extra = HStack({ spacing: 16, ...LEFT },
      VStack({ align: "leading", spacing: 0, width: ecw, frameAlign: "leading" }, gray("Te queda", 15), t(eur(s.tin - s.tout, L), 20, "bold", { privacy: true })),
      VStack({ align: "leading", spacing: 0, width: ecw, frameAlign: "leading" }, gray("Media por día", 15), t(eur(spent ? s.tout / spent : 0, L), 20, "bold", { privacy: true })));
    if (wide) {
      const half = (ctx.width - 48 - 24) / 2;
      return HStack({ ...root, spacing: 24, align: "top" },
        VStack({ spacing: 6, width: half, maxHeight: "infinity", frameAlign: "topLeading" }, head("Gasto diario · " + mes, 15), dayChart(s, H - 20 - 6 - 20 - 12 - 44, L), Spacer({ minLength: 0 }), extra),
        cats((half - 16) / 2));
    }
    const chartH = Math.min(160, H - colH - 12 - 20 - 6 - 20 - (xl ? 12 + 42 : 0));
    return VStack({ ...root, spacing: 12 },
      VStack({ spacing: 6, ...LEFT }, head("Gasto diario · " + mes, 15), dayChart(s, chartH, L)),
      cats((ctx.width - 48 - 16) / 2),
      xl ? Spacer({ minLength: 0 }) : null,
      xl ? extra : null);
  },
  lockScreen: {
    circular: ctx => VStack({ spacing: 0 }, Icon("wallet", { font: 15, label: "Gastos" }), Text(eur(ctx.state.tout, ctx.locale).replace(" €", ""), { font: 15, weight: "semibold", lineLimit: 1, minScale: 0.6, privacy: true })),
    rectangular: ctx => VStack({ align: "leading", spacing: 0, maxWidth: "infinity", frameAlign: "leading" },
      Text("Cuentas · " + (monthOf(ctx.state.desde, ctx.locale) || "mes"), { font: 15, weight: "semibold", lineLimit: 1 }),
      Text("Gastos " + eur(ctx.state.tout, ctx.locale), { font: 15, lineLimit: 1, minScale: 0.6, privacy: true }),
      Text("Ingresos " + eur(ctx.state.tin, ctx.locale), { font: 15, lineLimit: 1, minScale: 0.6, color: "secondary", privacy: true })),
    inline: ctx => Text("Gastado " + eur(ctx.state.tout, ctx.locale), { privacy: true }),
  },
};

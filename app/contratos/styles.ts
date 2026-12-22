// Estilos de la propuesta de Ingri, acotados a .ct-root (no tocan el resto del portal)
export const CONTRATOS_CSS = `
.ct-root{--bg:#F6F5FB;--s1:#FFFFFF;--s2:#F0EEF8;--bd:#E3E0F2;--tx:#140F3D;--tx2:#5E5A86;--cyan:#0E9F96;--purple:#7B3BA3;--mag:#C8325F;--amber:#B97A10;
  background:var(--bg);color:var(--tx);font-size:15px;line-height:1.5;margin:-2rem;padding:28px 20px 60px;min-height:100%}
.ct-wrap{max-width:1200px;margin:0 auto}
.ct-root header{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:flex-end;gap:12px;margin-bottom:24px;padding-bottom:18px;border-bottom:3px solid transparent;border-image:linear-gradient(90deg,#62E0D8,#9B4FC0,#E0457B) 1}
.ct-root .brand{color:var(--purple);font-weight:600;letter-spacing:.12em;font-size:12px;text-transform:uppercase}
.ct-root h1{margin:4px 0 6px;font-size:30px;font-weight:700;line-height:1.2}
.ct-root .lead{color:var(--tx2);margin:0}.ct-root .lead b{color:var(--tx)}
.ct-root .stamp{font-size:12px;color:var(--tx2);background:var(--s2);border:1px solid var(--bd);border-radius:999px;padding:6px 12px;white-space:nowrap}
.ct-root .kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:14px;margin-bottom:18px}
.ct-root .ccard{background:var(--s1);border:1px solid var(--bd);border-radius:14px;padding:18px;box-shadow:0 1px 2px rgba(20,15,61,.05)}
.ct-root .kpi .label{font-size:13px;color:var(--tx2)}.ct-root .kpi .num{font-size:36px;font-weight:600;margin-top:4px;line-height:1.2}
.ct-root .grid2{display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:14px;margin-bottom:18px}
.ct-root section.ccard{margin-bottom:18px}
.ct-root h2{font-size:18px;margin:0 0 4px;font-weight:600}
.ct-root .sub{color:var(--tx2);font-size:13px;margin:0 0 14px}
.ct-root .bar{display:grid;grid-template-columns:150px 1fr 34px;align-items:center;gap:10px;margin:8px 0}
.ct-root .bar .l{font-size:13px;color:var(--tx2);text-align:right;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ct-root .bar .t{background:var(--s2);border-radius:6px;height:22px;overflow:hidden}
.ct-root .bar .f{height:100%;border-radius:6px;background:linear-gradient(90deg,#9B4FC0,#62E0D8)}
.ct-root .bar .v{font-weight:600;font-size:14px}
.ct-root .tw{overflow-x:auto}
.ct-root table{width:100%;border-collapse:collapse;font-size:14px}
.ct-root th{text-align:left;color:var(--tx2);font-weight:500;font-size:12px;text-transform:uppercase;letter-spacing:.04em;padding:8px 10px;border-bottom:1px solid var(--bd);white-space:nowrap}
.ct-root td{padding:9px 10px;border-bottom:1px solid var(--bd);vertical-align:top}
.ct-root td.n{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
.ct-root .nw{white-space:nowrap}
.ct-root .bad{color:var(--mag);font-weight:600}.ct-root .ok{color:var(--cyan)}.ct-root .warn{color:var(--amber);font-weight:600}
.ct-root .pill{display:inline-block;font-size:12px;padding:2px 10px;border-radius:999px;white-space:nowrap;border:1px solid var(--bd);background:var(--s2)}
.ct-root .p-Activo{background:#E2F8F6;border-color:#9EE3DE;color:#0B7D76}
.ct-root .p-Por-renovar{background:#FDF1DC;border-color:#F2CF94;color:#94600A}
.ct-root .p-En-negociación{background:#F2E8F8;border-color:#D6B8E8;color:#6A2F8F}
.ct-root .p-Terminado,.ct-root .p-Pausado{color:var(--tx2)}
.ct-root .p-fuga{background:#FCE4EC;border-color:#F3A9C0;color:#B5265A;margin-left:6px}
.ct-root .tools{display:flex;flex-wrap:wrap;gap:10px;margin-bottom:12px}
.ct-root .tools input,.ct-root .tools select{background:var(--s1);border:1px solid var(--bd);color:var(--tx);border-radius:8px;padding:8px 12px;font:inherit;font-size:14px}
.ct-root .tools input{flex:1;min-width:180px}
.ct-root tr.row{cursor:pointer}.ct-root tr.row:hover td{background:var(--s2)}
.ct-root tr.det td{background:var(--s2);font-size:13px}
.ct-root .dl{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:10px 20px}
.ct-root .dl div span{display:block;color:var(--tx2);font-size:11px;text-transform:uppercase;letter-spacing:.05em}
.ct-root a.lk{color:var(--cyan)}
.ct-root .empty{color:var(--tx2);font-size:13px}
.ct-root .actions{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.ct-root .kbtn{text-align:left;cursor:pointer;font:inherit;color:inherit;transition:box-shadow .15s,transform .15s}
.ct-root .kbtn:hover{box-shadow:0 4px 14px rgba(20,15,61,.12);transform:translateY(-1px)}
.ct-root .kbtn.on{outline:2px solid #9B4FC0;outline-offset:-2px}
.ct-root .kbtn .ver{font-size:12px;color:var(--purple);margin-top:6px}
.ct-root .klist{border-left:4px solid #9B4FC0}
.ct-root .khead{display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:8px}
.ct-root .kclose{font-size:13px;color:var(--tx2);background:none;border:0;cursor:pointer}
.ct-root footer{color:var(--tx2);font-size:12px;margin-top:24px}
@media (max-width:600px){.ct-root h1{font-size:24px}.ct-root .bar{grid-template-columns:110px 1fr 30px}}
`;

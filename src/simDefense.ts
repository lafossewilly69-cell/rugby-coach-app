import { facteurDuree, pointSur } from './trajet';
// Simulateur de défenses : moteur de simulation et dessin des résultats.
// Les trois défenses (individuelle, montée, glissante) sont jouées image par image
// contre les mouvements d'une combinaison.
type Joueur = { id: string; x: number; y: number; numero: number; equipe: 'nous' | 'eux' };
type Fleche = { id: string; x1: number; y1: number; x2: number; y2: number; cibleId?: string; estBallon?: boolean; ordre: number; pts?: { x: number; y: number }[] };
type Etape = { id: string; nom: string; joueurs: Joueur[]; ballon: { x: number; y: number }; fleches: Fleche[] };
const W = 800;

export type Pt = { x: number; y: number };
export type Def = Joueur & { ligne: boolean; rideau: 1 | 2 | 3 };
export type SimFrame = { att: Joueur[]; bal: Pt; def: Def[]; etape: number };
export type SimIntervalle = { m: number; frame: number; ida: string; idb: string };
export type SimResultat = {
  id: string; nom: string; frames: SimFrame[];
  plaque: { frame: number; etape: number; x: number; y: number } | null;
  battusFrame: Record<string, number>; nbBattus: number; gain: number;
  intervalle: SimIntervalle | null;
  statut: 'plaque' | 'battue' | 'faille' | 'tient'; score: number;
};
type SimBase = { att: Joueur[]; bal: Pt; etape: number; bouge: boolean };
type SimCtx = { systeme: string; y0: number[]; ball0: Pt; ids: Set<string>; marque: Record<string, string>; petitHaut: boolean };

export const SYSTEMES = [
  { id: 'individuelle', nom: 'Individuelle' },
  { id: 'montee', nom: 'Montée' },
  { id: 'glissante', nom: 'Glissante' },
];
const PXM = 7.2;       // pixels par mètre
const TICKS = 40;      // durée d'un groupe de flèches avec course
const TICKS_PASSE = 16; // durée d'un groupe qui ne contient que des passes
const DELAI = 6;       // délai de réaction de la défense (ticks)
const V_DEF = 2.4;     // vitesse max d'un défenseur (px par tick)
const R_PLAQ = 15;     // distance de plaquage
const ECART_R2 = 55;   // 2e rideau : distance derrière la ligne (px)
const ECART_R3 = 110;  // 3e rideau : distance derrière la ligne (px)

function positionsSim(cur: Joueur[], bal: Pt, g: Fleche[], k: number, b0: number): { att: Joueur[]; bal: Pt } {
  const att = cur.map(j => {
    const f = g.find(ff => ff.cibleId === j.id);
    if (!f) return j;
    const p = pointSur(f, Math.min(1, k / (b0 * facteurDuree(f))));
    return { ...j, x: p.x, y: p.y };
  });
  const fb = g.find(ff => ff.estBallon);
  return { att, bal: fb ? pointSur(fb, Math.min(1, k / (b0 * facteurDuree(fb)))) : bal };
}

function porteurDe(att: Joueur[], bal: Pt): Joueur | null {
  let r: Joueur | null = null;
  let dm = 23;
  for (let k = 0; k < att.length; k++) {
    const dd = Math.hypot(att[k].x - bal.x, att[k].y - bal.y);
    if (dd < dm) { dm = dd; r = att[k]; }
  }
  return r;
}

function pasDef(d: Def, tx: number, ty: number, vAv: number, vAr: number, vLat: number): Def {
  const dx = tx - d.x, dy = ty - d.y;
  const mx = dx < 0 ? Math.max(dx, -vAv) : Math.min(dx, vAr);
  const my = Math.max(-vLat, Math.min(vLat, dy));
  return { ...d, x: d.x + mx, y: Math.min(495, Math.max(25, d.y + my)) };
}

function espacerSim(ys: number[], mini: number, lo: number, hi: number): number[] {
  const r = ys.map(y => Math.min(hi, Math.max(lo, y)));
  if (r.length === 0) return r;
  for (let k = 1; k < r.length; k++) if (r[k] < r[k - 1] + mini) r[k] = r[k - 1] + mini;
  r[r.length - 1] = Math.min(r[r.length - 1], hi);
  for (let k = r.length - 2; k >= 0; k--) if (r[k] > r[k + 1] - mini) r[k] = r[k + 1] - mini;
  return r;
}

// Écarte les défenseurs d'au moins 'mini' px en les déplaçant le moins possible
function ecarterMini(ys: number[], mini: number, lo: number, hi: number): number[] {
  const n = ys.length;
  if (n === 0) return [];
  const blocs: { s: number; n: number }[] = [];
  ys.forEach((y, i) => {
    blocs.push({ s: y - i * mini, n: 1 });
    while (blocs.length > 1 && blocs[blocs.length - 2].s / blocs[blocs.length - 2].n > blocs[blocs.length - 1].s / blocs[blocs.length - 1].n) {
      const b = blocs.pop() as { s: number; n: number };
      blocs[blocs.length - 1].s += b.s;
      blocs[blocs.length - 1].n += b.n;
    }
  });
  const r: number[] = [];
  blocs.forEach(b => { for (let k = 0; k < b.n; k++) r.push(b.s / b.n + r.length * mini); });
  const dec = r[0] < lo ? lo - r[0] : r[n - 1] > hi ? hi - r[n - 1] : 0;
  return r.map(v => v + dec);
}

function suivantDef(def: Def[], obs: { att: Joueur[]; bal: Pt }, c: SimCtx, net: number): Def[] {
  if (obs.att.length === 0) return def;
  const act0 = obs.att.filter(j => c.ids.has(j.id));
  const act = act0.length ? act0 : obs.att;
  let front = obs.bal.x;
  for (let k = 0; k < act.length; k++) if (act[k].x > front) front = act[k].x;
  // 2e rideau : l'ailier du petit côté ; 3e rideau : l'arrière
  const mur = (d: Def) => {
    if (d.rideau === 2) return pasDef(d, front + 38 + ECART_R2, (obs.bal.y + (c.petitHaut ? 20 : 500)) / 2, V_DEF * 0.8, V_DEF * 0.8, V_DEF * 0.8);
    return pasDef(d, front + 38 + ECART_R3, obs.bal.y, V_DEF * 0.8, V_DEF * 0.8, V_DEF * 0.8);
  };
  const ligne = def.filter(d => d.ligne);
  const por = porteurDe(obs.att, obs.bal);
  const facMontee = (d: Def) => (c.systeme !== 'montee' ? 1 : d.numero === 12 || d.numero === 13 ? 1.32 : 1.15);
  const zone = c.systeme === 'montee' ? 55 : c.systeme === 'glissante' ? 45 : 30;
  const portee = c.systeme === 'montee' ? 85 : c.systeme === 'glissante' ? 65 : 50;
  const engager = (r: Def[]): Def[] => r.map((v, k) => {
    const d = def[k];
    if (por && d.ligne && Math.abs(d.y - por.y) <= zone && d.x > por.x - 10 && Math.hypot(d.x - por.x, d.y - por.y) <= portee) return pasDef(d, por.x + 12, por.y, V_DEF * facMontee(d), V_DEF * 0.8, V_DEF);
    return v;
  });
  if (c.systeme === 'glissante') {
    // dès que le 10 a passé le ballon, la défense se décale d'un joueur (net = nombre de décalages)
    const n = c.y0.length;
    const sp = n > 1 ? c.y0[1] - c.y0[0] : 0;
    const cible = c.y0.map((_, k) => {
      const q = k + net;
      return q < 0 ? c.y0[0] + q * sp : q > n - 1 ? c.y0[n - 1] + (q - n + 1) * sp : c.y0[q];
    });
    const ys = espacerSim(cible, 28, 25, 495);
    return engager(def.map(d => d.ligne ? pasDef(d, front + 38, ys[ligne.indexOf(d)], V_DEF * 0.7, V_DEF * 0.8, V_DEF) : mur(d)));
  }
  if (c.systeme === 'montee') {
    // montée : les 12 et 13 montent un peu plus vite
    return engager(def.map(d => {
      if (!d.ligne) return mur(d);
      let ch = act[0];
      for (let k = 1; k < act.length; k++) if (Math.abs(act[k].y - d.y) < Math.abs(ch.y - d.y)) ch = act[k];
      return pasDef(d, Math.max(ch.x, obs.bal.x) + 22, ch.y, V_DEF * facMontee(d), V_DEF * 0.8, 0.7);
    }));
  }
  // individuelle : chaque défenseur monte droit en face de son vis-à-vis
  return engager(def.map(d => {
    if (!d.ligne) return mur(d);
    const id = c.marque[d.id];
    const a = id ? obs.att.find(j => j.id === id) : undefined;
    if (a) return pasDef(d, Math.max(a.x, obs.bal.x) + 28, a.y, V_DEF, V_DEF * 0.8, 0.8);
    return pasDef(d, front + 38, d.y, V_DEF * 0.7, V_DEF * 0.8, 0.3);
  }));
}

export function simulerDefense(etapes: Etape[], systeme: string): SimResultat {
  const nomSys = (SYSTEMES.find(s => s.id === systeme) || SYSTEMES[0]).nom;
  let dxTot = 0;
  etapes.forEach(e => e.fleches.forEach(f => { dxTot += f.x2 - f.x1; }));
  const sens = dxTot < 0 ? -1 : 1;
  const m = (x: number) => (sens === 1 ? x : W - x);

  // 1. Mouvements des attaquants et du ballon, image par image
  const base: SimBase[] = [];
  const passes: { frame: number; numero: number; dy: number }[] = [];
  etapes.forEach((e, ei) => {
    let cur = e.joueurs.filter(j => j.equipe === 'nous').map(j => ({ ...j, x: m(j.x) }));
    let bal: Pt = { x: m(e.ballon.x), y: e.ballon.y };
    const fs = e.fleches.map(f => ({ ...f, x1: m(f.x1), x2: m(f.x2), pts: f.pts ? f.pts.map(p => ({ x: m(p.x), y: p.y })) : undefined }));
    const ordres: number[] = [];
    fs.forEach(f => { if (ordres.indexOf(f.ordre) < 0) ordres.push(f.ordre); });
    ordres.sort((a, b) => a - b);
    if (ordres.length === 0) {
      for (let k = 0; k < 20; k++) base.push({ att: cur, bal, etape: ei, bouge: false });
      return;
    }
    ordres.forEach(o => {
      const g = fs.filter(f => f.ordre === o);
      const b0 = g.some(f => !f.estBallon) ? TICKS : TICKS_PASSE;
      let duree = b0;
      g.forEach(f => { duree = Math.max(duree, Math.ceil(b0 * facteurDuree(f))); });
      g.filter(f => f.estBallon).forEach(fb => {
        let pas: Joueur | null = null;
        let bd = 25;
        for (let k = 0; k < cur.length; k++) {
          const dd = Math.hypot(cur[k].x - fb.x1, cur[k].y - fb.y1);
          if (dd < bd) { bd = dd; pas = cur[k]; }
        }
        // une flèche de ballon qui suit la course de son porteur n'est pas une passe
        const porte = pas ? g.some(f => f.cibleId === pas?.id && Math.hypot(f.x2 - fb.x2, f.y2 - fb.y2) < 12) : true;
        if (pas && !porte) passes.push({ frame: base.length + 3, numero: pas.numero, dy: fb.y2 - fb.y1 });
      });
      for (let k = 1; k <= duree; k++) {
        const p = positionsSim(cur, bal, g, k, b0);
        base.push({ att: p.att, bal: p.bal, etape: ei, bouge: true });
        if (k === duree) { cur = p.att; bal = p.bal; }
      }
    });
  });
  for (let k = 0; k < 20; k++) base.push({ ...base[base.length - 1], bouge: true });

  // Glissante : à partir de la passe du 10, la défense se décale d'un joueur à chaque passe, dans le sens du ballon
  const netAt: number[] = [];
  let net = 0;
  let declenche = false;
  let np = 0;
  for (let i = 0; i < base.length; i++) {
    while (np < passes.length && passes[np].frame <= i) {
      if (passes[np].numero === 10) declenche = true;
      if (declenche) net += passes[np].dy > 5 ? 1 : passes[np].dy < -5 ? -1 : 0;
      np++;
    }
    netAt.push(net);
  }

  // 2. Défense créée par le simulateur
  const premier = base[0];
  const ids = new Set<string>();
  etapes.forEach(e => e.fleches.forEach(f => {
    if (f.cibleId) ids.add(f.cibleId);
    if (f.estBallon) {
      const pts = [{ x: f.x1, y: f.y1 }, { x: f.x2, y: f.y2 }];
      for (let q = 0; q < pts.length; q++) {
        let bj: Joueur | null = null;
        let bd = 25;
        for (let k = 0; k < e.joueurs.length; k++) {
          const dd = Math.hypot(e.joueurs[k].x - pts[q].x, e.joueurs[k].y - pts[q].y);
          if (e.joueurs[k].equipe === 'nous' && dd < bd) { bd = dd; bj = e.joueurs[k]; }
        }
        if (bj) ids.add(bj.id);
      }
    }
  }));
  const actifs0 = premier.att.filter(j => ids.has(j.id));
  const actifs = actifs0.length ? actifs0 : premier.att;
  let frontX = 200;
  for (let k = 0; k < actifs.length; k++) if (k === 0 || actifs[k].x > frontX) frontX = actifs[k].x;
  const ligneX0 = Math.min(700, frontX + 60);
  // Un défenseur par attaquant, au même poste (même numéro) et dans le même ordre latéral
  const tri0 = premier.att.slice().sort((a, b) => a.y - b.y);
  const petitHaut = premier.bal.y < 260;
  const ailiers = tri0.filter(a => a.numero === 11 || a.numero === 14);
  const r2 = ailiers.length ? (petitHaut ? ailiers[0] : ailiers[ailiers.length - 1]) : null;
  const r3 = tri0.filter(a => a.numero === 15);
  const enLigne = tri0.filter(a => a !== r2 && a.numero !== 15);
  const yLigne = systeme === 'individuelle'
    ? ecarterMini(enLigne.map(a => a.y), 22, 45, 475)
    : enLigne.map((_, k) => (enLigne.length > 1 ? 45 + k * (430 / (enLigne.length - 1)) : 260));
  let def: Def[] = enLigne.map((a, k) => ({ id: 'd' + a.id, numero: a.numero, equipe: 'eux' as const, x: ligneX0 + (systeme === 'individuelle' && k % 2 === 1 ? 14 : 0), y: yLigne[k], ligne: true, rideau: 1 as const }));
  if (r2) def.push({ id: 'd' + r2.id, numero: r2.numero, equipe: 'eux' as const, x: Math.min(745, ligneX0 + ECART_R2), y: (premier.bal.y + (petitHaut ? 20 : 500)) / 2, ligne: false, rideau: 2 as const });
  r3.forEach(a => {
    def.push({ id: 'd' + a.id, numero: a.numero, equipe: 'eux' as const, x: Math.min(745, ligneX0 + ECART_R3), y: premier.bal.y, ligne: false, rideau: 3 as const });
  });
  const marque: Record<string, string> = {};
  if (systeme === 'individuelle') enLigne.forEach(a => { marque['d' + a.id] = a.id; });
  const ctx: SimCtx = { systeme, y0: yLigne, ball0: premier.bal, ids, marque, petitHaut };

  // 3. Simulation image par image : défense, plaquage, défenseurs battus, intervalles
  const out: SimFrame[] = [];
  const battus: Record<string, number> = {};
  let plaque: SimResultat['plaque'] = null;
  for (let i = 0; i < base.length; i++) {
    const b = base[i];
    const io = Math.max(0, i - DELAI);
    if (b.bouge) def = suivantDef(def, base[io], ctx, netAt[io]);
    const porteur = porteurDe(b.att, b.bal);
    let touche = false;
    if (porteur) {
      for (let k = 0; k < def.length; k++) {
        if (battus[def[k].id] === undefined && porteur.x > def[k].x + 16 && Math.abs(porteur.y - def[k].y) <= 32) battus[def[k].id] = i;
        if (Math.hypot(def[k].x - porteur.x, def[k].y - porteur.y) <= R_PLAQ) touche = true;
      }
    }
    out.push({ att: b.att, bal: b.bal, def, etape: b.etape });
    if (touche && porteur) {
      plaque = { frame: i, etape: b.etape, x: porteur.x, y: porteur.y };
      for (let k = 0; k < 14; k++) out.push({ att: b.att, bal: b.bal, def, etape: b.etape });
      break;
    }
  }

  const iFin = plaque ? plaque.frame : out.length - 1;
  const fin = out[iFin].bal;
  let inter: SimIntervalle | null = null;
  const ordF = out[iFin].def.filter(d => d.ligne).sort((p, q) => p.y - q.y);
  for (let k = 0; k + 1 < ordF.length; k++) {
    const mm = Math.max(0, (ordF[k + 1].y - ordF[k].y - 26) / PXM);
    const my = (ordF[k + 1].y + ordF[k].y) / 2;
    const mx = (ordF[k + 1].x + ordF[k].x) / 2;
    if (Math.abs(my - fin.y) <= 150 && mx >= fin.x - 10 && (!inter || mm > inter.m)) inter = { m: mm, frame: iFin, ida: ordF[k].id, idb: ordF[k + 1].id };
  }
  const gain = Math.round((fin.x - premier.bal.x) / PXM);
  const nbBattus = Object.keys(battus).length;
  const intervalle: SimIntervalle | null = inter ? { m: Math.round(inter.m * 10) / 10, frame: inter.frame, ida: inter.ida, idb: inter.idb } : null;
  const statut = plaque ? 'plaque' : nbBattus >= 2 ? 'battue' : nbBattus === 1 ? 'faille' : 'tient';
  const frames: SimFrame[] = out.map(f => ({
    att: f.att.map(a => ({ ...a, x: m(a.x) })),
    bal: { x: m(f.bal.x), y: f.bal.y },
    def: f.def.map(d => ({ ...d, x: m(d.x) })),
    etape: f.etape,
  }));
  return {
    id: systeme, nom: nomSys, frames,
    plaque: plaque ? { frame: plaque.frame, etape: plaque.etape, x: m(plaque.x), y: plaque.y } : null,
    battusFrame: battus, nbBattus, gain, intervalle, statut,
    score: nbBattus * 2 + gain / 4 - (plaque ? 6 : 0),
  };
}

function disqueSim(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, col: string, num: number) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = col;
  ctx.fill();
  ctx.strokeStyle = 'white';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = 'white';
  ctx.font = 'bold ' + Math.round(r * 0.77) + 'px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(num), x, y);
}

export function dessinerSim(ctx: CanvasRenderingContext2D, terrain: (c: CanvasRenderingContext2D) => void, fr: SimFrame, res: SimResultat, i: number, t: { joueurs: number; ballon: number }) {
  terrain(ctx);
  ctx.setLineDash([]);
  const it = res.intervalle;
  if (it && it.m >= 2 && i >= it.frame - 12) {
    const f2 = res.frames[it.frame];
    const a = f2.def.find(d => d.id === it.ida);
    const b = f2.def.find(d => d.id === it.idb);
    if (a && b) {
      const ya = Math.min(a.y, b.y) + 14;
      const h = Math.max(4, Math.max(a.y, b.y) - 14 - ya);
      const xm = (a.x + b.x) / 2;
      ctx.fillStyle = 'rgba(46,204,113,0.40)';
      ctx.fillRect(xm - 26, ya, 52, h);
      ctx.strokeStyle = '#2ecc71';
      ctx.lineWidth = 2;
      ctx.strokeRect(xm - 26, ya, 52, h);
      ctx.fillStyle = 'white';
      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(it.m + ' m', xm, ya + h / 2);
    }
  }
  fr.def.forEach(d => {
    disqueSim(ctx, d.x, d.y, 13 * t.joueurs, '#e74c3c', d.numero);
    const bi = res.battusFrame[d.id];
    if (bi !== undefined && bi <= i) {
      ctx.beginPath();
      ctx.arc(d.x, d.y, 19 * t.joueurs, 0, Math.PI * 2);
      ctx.strokeStyle = '#2ecc71';
      ctx.lineWidth = 3;
      ctx.stroke();
    }
  });
  fr.att.forEach(a => disqueSim(ctx, a.x, a.y, 13 * t.joueurs, '#1a5276', a.numero));
  ctx.save();
  ctx.translate(fr.bal.x, fr.bal.y);
  ctx.scale(t.ballon, t.ballon);
  ctx.fillStyle = '#c8860a';
  ctx.beginPath();
  ctx.ellipse(0, 0, 9, 6, Math.PI / 6, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'white';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();
  if (res.plaque && i >= res.plaque.frame) {
    ctx.beginPath();
    ctx.arc(res.plaque.x, res.plaque.y, 22, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(179,38,30,0.75)';
    ctx.fill();
    ctx.fillStyle = 'white';
    ctx.font = 'bold 22px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('✖', res.plaque.x, res.plaque.y + 1);
  }
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  ctx.fillRect(8, 6, 250, 24);
  ctx.fillStyle = 'white';
  ctx.font = 'bold 13px sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('Défense ' + res.nom + ' · étape ' + (fr.etape + 1), 14, 18);
}

export function libelleStatut(r: SimResultat): string {
  if (r.statut === 'plaque') return '🛑 Plaqué à l\'étape ' + ((r.plaque ? r.plaque.etape : 0) + 1);
  if (r.statut === 'battue') return '✅ Défense battue';
  if (r.statut === 'faille') return '⚠️ Une faille s\'ouvre';
  return '🛡️ La défense tient';
}

export function couleurStatut(r: SimResultat): string {
  if (r.statut === 'plaque') return '#b3261e';
  if (r.statut === 'battue') return '#1e8e3e';
  if (r.statut === 'faille') return '#b06000';
  return '#5b6b64';
}

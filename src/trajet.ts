// Trajectoires des flèches : une flèche peut être droite ou courbe.
// Une flèche courbe garde ses extrémités (x1,y1 -> x2,y2) et un chemin lissé dans "pts".
export type Pt = { x: number; y: number };
type Traj = { x1: number; y1: number; x2: number; y2: number; pts?: Pt[] };

export function chemin(f: Traj): Pt[] {
  return f.pts && f.pts.length >= 2 ? f.pts : [{ x: f.x1, y: f.y1 }, { x: f.x2, y: f.y2 }];
}

// Position après une fraction t (0 à 1) de la longueur du chemin : vitesse constante
export function pointSur(f: Traj, t: number): Pt {
  const ch = chemin(f);
  const tt = Math.min(1, Math.max(0, t));
  if (ch.length === 2) return { x: ch[0].x + (ch[1].x - ch[0].x) * tt, y: ch[0].y + (ch[1].y - ch[0].y) * tt };
  const cum: number[] = [0];
  for (let i = 1; i < ch.length; i++) cum.push(cum[i - 1] + Math.hypot(ch[i].x - ch[i - 1].x, ch[i].y - ch[i - 1].y));
  const total = cum[cum.length - 1];
  if (total < 0.001) return ch[0];
  const cible = tt * total;
  let i = 1;
  while (i < cum.length - 1 && cum[i] < cible) i++;
  const seg = cum[i] - cum[i - 1];
  const u = seg < 0.001 ? 0 : (cible - cum[i - 1]) / seg;
  return { x: ch[i - 1].x + (ch[i].x - ch[i - 1].x) * u, y: ch[i - 1].y + (ch[i].y - ch[i - 1].y) * u };
}

// Direction de la pointe (calculée sur les derniers pixels pour rester stable)
export function angleFin(f: Traj): number {
  const ch = chemin(f);
  const fin = ch[ch.length - 1];
  let k = ch.length - 2;
  while (k > 0 && Math.hypot(fin.x - ch[k].x, fin.y - ch[k].y) < 14) k--;
  return Math.atan2(fin.y - ch[k].y, fin.x - ch[k].x);
}

function distSeg(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x, dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  const u = l2 < 0.0001 ? 0 : Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
  return Math.hypot(p.x - (a.x + u * dx), p.y - (a.y + u * dy));
}

export function distanceChemin(f: Traj, x: number, y: number): number {
  const ch = chemin(f);
  let m = Infinity;
  for (let i = 0; i + 1 < ch.length; i++) m = Math.min(m, distSeg({ x, y }, ch[i], ch[i + 1]));
  return m;
}

// Courbe qui passe par le point h au milieu de la flèche (poignée)
export function courbePar(f: Traj, h: Pt): Pt[] | undefined {
  const p0 = { x: f.x1, y: f.y1 }, p2 = { x: f.x2, y: f.y2 };
  if (distSeg(h, p0, p2) < 5) return undefined;
  const q = { x: 2 * h.x - (p0.x + p2.x) / 2, y: 2 * h.y - (p0.y + p2.y) / 2 };
  const pts: Pt[] = [];
  for (let i = 0; i <= 20; i++) {
    const t = i / 20, u = 1 - t;
    pts.push({ x: u * u * p0.x + 2 * u * t * q.x + t * t * p2.x, y: u * u * p0.y + 2 * u * t * q.y + t * t * p2.y });
  }
  return pts;
}

function simplifier(p: Pt[], tol: number): Pt[] {
  if (p.length < 3) return p;
  const a = p[0], b = p[p.length - 1];
  let imax = 0, dmax = 0;
  for (let i = 1; i < p.length - 1; i++) {
    const d = distSeg(p[i], a, b);
    if (d > dmax) { dmax = d; imax = i; }
  }
  if (dmax <= tol) return [a, b];
  const g = simplifier(p.slice(0, imax + 1), tol);
  const dr = simplifier(p.slice(imax), tol);
  return g.slice(0, -1).concat(dr);
}

function lisser(p: Pt[], n: number): Pt[] {
  let r = p;
  for (let k = 0; k < n; k++) {
    const s: Pt[] = [r[0]];
    for (let i = 0; i < r.length - 1; i++) {
      s.push({ x: 0.75 * r[i].x + 0.25 * r[i + 1].x, y: 0.75 * r[i].y + 0.25 * r[i + 1].y });
      s.push({ x: 0.25 * r[i].x + 0.75 * r[i + 1].x, y: 0.25 * r[i].y + 0.75 * r[i + 1].y });
    }
    s.push(r[r.length - 1]);
    r = s;
  }
  return r;
}

// Trajectoire tracée au doigt : renvoie le chemin lissé, ou rien si le tracé est quasi droit
export function trajetLibre(d: Pt, trace: Pt[], e: Pt): Pt[] | undefined {
  const brut = [d].concat(trace).concat([e]);
  if (Math.hypot(e.x - d.x, e.y - d.y) < 1) return undefined;
  let dev = 0;
  for (let i = 0; i < brut.length; i++) dev = Math.max(dev, distSeg(brut[i], d, e));
  if (dev < 12) return undefined;
  const s = simplifier(brut, 3);
  const r = lisser(s.length > 2 ? s : brut, 2);
  r[0] = d;
  r[r.length - 1] = e;
  return r;
}

// Rapport entre la longueur de la courbe et la ligne droite : sert à garder la même vitesse
export function facteurDuree(f: Traj): number {
  const ch = chemin(f);
  if (ch.length === 2) return 1;
  let l = 0;
  for (let i = 1; i < ch.length; i++) l += Math.hypot(ch[i].x - ch[i - 1].x, ch[i].y - ch[i - 1].y);
  const corde = Math.hypot(f.x2 - f.x1, f.y2 - f.y1);
  return corde < 1 ? 1 : Math.max(1, l / corde);
}

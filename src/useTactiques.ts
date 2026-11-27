import { useState, useEffect } from 'react';
import { collection, doc, getDoc, onSnapshot, setDoc, deleteDoc } from 'firebase/firestore';
import { db } from './firebase';

// Chaque tactique est un document séparé dans la collection « rugby-tactiques » :
// plus de limite de taille, et deux coachs qui enregistrent en même temps ne s'écrasent plus.
type Base = { id: string; nom: string };

// Copie une seule fois l'ancienne liste (document « rugby-schemas ») vers les nouveaux documents.
// L'ancien document n'est pas touché : il reste comme sauvegarde.
export async function migrerAncienneListe(): Promise<void> {
  try {
    const drapeau = doc(db, 'rugby-data', 'rugby-tactiques-migre');
    if ((await getDoc(drapeau)).exists()) return;
    const ancien = await getDoc(doc(db, 'rugby-data', 'rugby-schemas'));
    if (ancien.exists()) {
      const liste = JSON.parse(ancien.data().json) as Base[];
      for (let k = 0; k < liste.length; k++) {
        const s = liste[k];
        const ref = doc(db, 'rugby-tactiques', s.id);
        if (!(await getDoc(ref)).exists()) {
          await setDoc(ref, { nom: s.nom, maj: Date.now(), json: JSON.stringify(s) });
        }
      }
    }
    await setDoc(drapeau, { ok: true, date: Date.now() });
  } catch (e) {
    console.error(e);
  }
}

export function useTactiques<T extends Base>() {
  const [liste, setListe] = useState<T[]>([]);
  useEffect(() => {
    migrerAncienneListe();
  }, []);
  useEffect(() => onSnapshot(collection(db, 'rugby-tactiques'), snap => {
    const l: T[] = [];
    snap.docs.forEach(d => {
      try { l.push(JSON.parse(d.data().json) as T); } catch (e) { console.error(e); }
    });
    l.sort((a, b) => (Number(a.id) || 0) - (Number(b.id) || 0));
    setListe(l);
  }, e => console.error(e)), []);
  const enregistrer = (s: T) =>
    setDoc(doc(db, 'rugby-tactiques', s.id), { nom: s.nom, maj: Date.now(), json: JSON.stringify(s) })
      .catch(e => alert('Erreur Firestore : ' + e.message));
  const supprimer = (id: string) =>
    deleteDoc(doc(db, 'rugby-tactiques', id))
      .catch(e => alert('Erreur Firestore : ' + e.message));
  return { liste, enregistrer, supprimer };
}

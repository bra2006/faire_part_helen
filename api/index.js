import { neon } from '@neondatabase/serverless';
import crypto from 'node:crypto';

const sql = neon(process.env.DATABASE_URL);
const GROUPES = [
  ['couple-1', 'Invités 1', 20], ['couple-2', 'Invités 2', 20], ['couple-3', 'Invités 3', 20],
  ['couple-4', 'Invités 4', 20], ['couple-5', 'Invités 5', 20], ['grand-mere', 'Invités 6', 150],
];

let prep = null;
function initialiser() {
  if (!prep) {
    prep = (async () => {
      await sql`CREATE TABLE IF NOT EXISTS groupes (
        id TEXT PRIMARY KEY, label TEXT NOT NULL, quota INTEGER NOT NULL,
        used INTEGER NOT NULL DEFAULT 0, token TEXT UNIQUE)`;
      await sql`CREATE TABLE IF NOT EXISTS invites (
        id TEXT PRIMARY KEY, groupe_id TEXT NOT NULL REFERENCES groupes(id),
        nom TEXT NOT NULL, statut TEXT NOT NULL DEFAULT 'attente', cree BIGINT NOT NULL)`;
    })().catch((e) => { prep = null; throw e; });
  }
  return prep;
}

const jeton = () => crypto.randomBytes(12).toString('hex');
const nettoyer = (s) => String(s ?? '').replace(/<[^>]*>/g, '').trim().slice(0, 100);

// Cookie admin : HMAC du mot de passe, jamais le mot de passe lui-même
const CLE = () => process.env.ADMIN_PASSWORD || '';
const signature = () => crypto.createHmac('sha256', CLE()).update('admin-v1').digest('hex');
function estAdmin(req) {
  if (!CLE()) return false;
  const m = /(?:^|;\s*)admin=([a-f0-9]+)/.exec(req.headers.cookie || '');
  if (!m) return false;
  const a = Buffer.from(m[1]), b = Buffer.from(signature());
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function groupeParToken(token) {
  return sql`SELECT id, label, quota, used FROM groupes WHERE token = ${token}`.then((r) => r[0]);
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ erreur: 'Méthode non autorisée' });
  const { action, ...p } = req.body || {};
  const token = String(p.token || '');

  try {
    await initialiser();
    switch (action) {
      case 'invite_lire': {
        const r = await sql`SELECT nom, statut FROM invites WHERE id = ${token}`;
        return r[0] ? res.json(r[0]) : res.status(404).json({ erreur: 'Lien introuvable' });
      }
      case 'invite_repondre': {
        if (!['oui', 'non'].includes(p.statut)) return res.status(400).json({ erreur: 'Réponse invalide' });
        const r = await sql`UPDATE invites SET statut = ${p.statut} WHERE id = ${token} RETURNING id`;
        return r.length ? res.json({ ok: true }) : res.status(404).json({ erreur: 'Lien introuvable' });
      }
      case 'groupe_lire': {
        const g = await groupeParToken(token);
        if (!g) return res.status(404).json({ erreur: 'Lien introuvable' });
        const invites = await sql`SELECT id, nom, statut FROM invites WHERE groupe_id = ${g.id} ORDER BY cree`;
        return res.json({ groupe: { label: g.label, quota: g.quota }, invites });
      }
      case 'groupe_ajouter': {
        const g = await groupeParToken(token);
        if (!g) return res.status(404).json({ erreur: 'Lien introuvable' });
        const nom = nettoyer(p.nom);
        if (!nom) return res.status(400).json({ erreur: 'Nom requis' });
        // Réservation atomique d'une place : échoue si le quota est atteint
        const reserve = await sql`UPDATE groupes SET used = used + 1
          WHERE id = ${g.id} AND used < quota RETURNING id`;
        if (!reserve.length) return res.status(409).json({ erreur: "Nombre maximum d'invités atteint" });
        try {
          await sql`INSERT INTO invites (id, groupe_id, nom, statut, cree)
            VALUES (${jeton()}, ${g.id}, ${nom}, 'attente', ${Date.now()})`;
        } catch (e) {
          await sql`UPDATE groupes SET used = used - 1 WHERE id = ${g.id}`;
          throw e;
        }
        return res.json({ ok: true });
      }
      case 'admin_connexion': {
        if (!CLE()) return res.status(500).json({ erreur: 'Configuration incomplète' });
        const a = Buffer.from(String(p.mot_de_passe || ''));
        const b = Buffer.from(CLE());
        const ok = a.length === b.length && crypto.timingSafeEqual(a, b);
        if (!ok) {
          await new Promise((r) => setTimeout(r, 1000));
          return res.status(403).json({ erreur: 'Mot de passe incorrect' });
        }
        res.setHeader('Set-Cookie', `admin=${signature()}; HttpOnly; Secure; SameSite=Strict; Path=/api; Max-Age=28800`);
        return res.json({ ok: true });
      }
      case 'admin_deconnexion':
        res.setHeader('Set-Cookie', 'admin=; HttpOnly; Secure; SameSite=Strict; Path=/api; Max-Age=0');
        return res.json({ ok: true });
      case 'admin_initialiser': {
        if (!estAdmin(req)) return res.status(403).json({ erreur: 'Non autorisé' });
        for (const [id, label, quota] of GROUPES) {
          await sql`INSERT INTO groupes (id, label, quota, used, token)
            VALUES (${id}, ${label}, ${quota}, 0, ${jeton()}) ON CONFLICT (id) DO NOTHING`;
        }
        return res.json({ ok: true });
      }
      case 'admin_tableau': {
        if (!estAdmin(req)) return res.status(403).json({ erreur: 'Non autorisé' });
        const groupes = await sql`SELECT g.id, g.label, g.quota, g.token,
            COUNT(i.id)::int AS total,
            COUNT(i.id) FILTER (WHERE i.statut = 'oui')::int AS oui,
            COUNT(i.id) FILTER (WHERE i.statut = 'non')::int AS non
          FROM groupes g LEFT JOIN invites i ON i.groupe_id = g.id
          GROUP BY g.id ORDER BY g.id`;
        return res.json({ groupes });
      }
      default:
        return res.status(400).json({ erreur: 'Action inconnue' });
    }
  } catch (e) {
    console.error('Erreur API :', e);
    return res.status(500).json({ erreur: 'Erreur serveur' });
  }
}

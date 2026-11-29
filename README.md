# Gestion des invités (Vercel + Neon)

## Mise en ligne
1. Poussez ce dossier dans le dépôt GitHub `faire_part_helen`.
2. Sur vercel.com : **Add New Project**, importez le dépôt GitHub.
3. Onglet **Storage** du projet : ajoutez une base **Neon Postgres**. Vercel renseigne `DATABASE_URL` automatiquement.
4. Dans **Settings > Environment Variables**, ajoutez `ADMIN_PASSWORD` (mot de passe long).
5. Redéployez.
6. Ouvrez `https://votre-projet.vercel.app/?admin=1`, connectez-vous, puis cliquez sur **Créer les groupes**.

## Structure
- `public/index.html` : interface du site.
- `api/index.js` : API Vercel et vérifications côté serveur.
- `package.json` : dépendance Neon Serverless.

## Fonctionnement
- Les quotas sont réservés de façon atomique dans PostgreSQL.
- Un lien de groupe permet d'ajouter des invités jusqu'au quota du groupe.
- Chaque invité reçoit ensuite un lien personnel pour répondre.
- Le cookie administrateur contient une signature HMAC, jamais le mot de passe en clair.

## Limites connues
- Toute personne disposant d'un lien personnel peut répondre pour l'invité concerné.
- Il n'y a pas de limitation de débit sur les tentatives de connexion administrateur.
- Testez avec quelques invités fictifs avant l'envoi réel.

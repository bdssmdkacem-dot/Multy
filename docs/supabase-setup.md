# Configuration Supabase — Multy

## État et limites
Supabase Auth et PostgreSQL avec Row Level Security (RLS) sont le chemin retenu pour les nouveaux modules de données. Le projet est configuré dans `supabase-config.js` avec une URL et une clé publishable publique ; cela ne prouve pas que les migrations ont été appliquées ni que le projet est prêt pour des données réelles. Aucun secret serveur n'est stocké dans le dépôt. Les pages `facturation.html` et les registres Transactions/Dépenses de `app.html` utilisent Supabase après connexion, si les migrations correspondantes sont présentes. Après connexion, Vue d’ensemble, Trésorerie et Rapports calculent leurs vues depuis au plus 200 transactions manuelles de la première entreprise sélectionnée; aucun solde bancaire n'est fourni. L’Équipe lit les membres et permet aux administrateurs de modifier les rôles via des fonctions PostgreSQL contrôlées. Le code d’invitation existe dans `supabase/functions/invite-firm-member`, mais il doit être déployé et configuré avant de pouvoir envoyer des e-mails. Les visiteurs déconnectés voient toujours une démo.

## 1. Créer le projet
1. Créez un projet Supabase dédié à l'environnement de développement/test.
2. Gardez les paramètres régionaux et la résidence des données à l'esprit avant de choisir la région ; vérifiez les implications applicables au Maroc avec un professionnel compétent.
3. Dans Project Settings / API, copiez uniquement l'URL du projet et la clé **publishable** (ou la clé anon legacy). Ne partagez jamais la clé `service_role` ni une clé secrète.

## 2. Appliquer le schéma et les politiques
Dans SQL Editor ou avec Supabase CLI, appliquez les migrations dans l'ordre uniquement après avoir confirmé l'état du projet :

1. `supabase/migrations/20261022110000_multy_auth_rls.sql` ajoute profils, cabinets, membres, entreprises, transactions, journal d'audit, RLS et `create_initial_firm`.
2. `supabase/migrations/20261029120000_multy_invoicing.sql` ajoute les clients et brouillons de facture avec isolation par entreprise, règles d'accès par rôle et totaux calculés depuis les lignes.
3. `supabase/migrations/20261030120000_multy_transactions.sql` ajoute la date opérationnelle et la catégorie au registre des transactions.
4. `supabase/migrations/20261101120000_multy_expenses.sql` ajoute le registre de dépenses avec RLS par entreprise et des droits de mutation selon le rôle.
5. `supabase/migrations/20261201090000_multy_team_access.sql` autorise la lecture des noms de profil entre membres du même cabinet, les changements de rôle audités par un administrateur et l’ajout audité d’un invité via un accès service_role réservé.

La chaîne de migrations n'a pas été appliquée au projet Supabase réel. Appliquez-la d'abord à une base de test isolée, exécutez `tests/test_supabase_migrations.py`, puis faites une revue de sécurité. Vérifiez le résultat dans Database / Tables et Authentication / Policies avant tout test.

La page Facturation utilise les migrations pour gérer les clients et brouillons, via une fonction transactionnelle soumise aux politiques RLS. La page Transactions lit et crée des mouvements manuels pour la première entreprise de l'espace. La page Dépenses permet de choisir parmi les entreprises autorisées par RLS, lire et créer des dépenses et modifier leur statut; toutes les requêtes sont filtrées par `company_id`. Vue d’ensemble, Trésorerie et Rapports résument les 200 mouvements les plus récents de l'entreprise active. Les visiteurs déconnectés voient toujours des exemples temporaires. Aucune banque n'est connectée. Les justificatifs de dépenses ne sont pas téléversés ni stockés. La facturation ne permet que les brouillons ; numérotation, émission, avoirs, export PDF et paiements réels ne sont pas encore implémentés. Le service d'invitation n'est pas déployé sur le projet. Après validation sur un projet de test isolé, déployez-le en ciblant explicitement le projet voulu : `supabase functions deploy invite-firm-member --project-ref <project-ref>`. Laissez la vérification JWT activée. Ajoutez l'URL exacte `https://bdssmdkacem-dot.github.io/Multy/auth.html` aux Redirect URLs Supabase (ou fournissez `MULTY_INVITE_REDIRECT_URL` côté Edge Function pour un environnement différent), puis configurez un SMTP fiable. N'activez l'interface d'invitation qu'après le déploiement et un test de bout en bout. Aucun secret serveur n'est requis dans le navigateur. La révocation, les paiements et les documents nécessitent encore des flux supplémentaires. Les taux de TVA des lignes sont fournis par l'utilisateur sans taux par défaut ; leur traitement fiscal et les mentions légales doivent être validés par un professionnel marocain. Le journal d'audit évite de copier les coordonnées clients, adresses e-mail, descriptions, noms de fournisseurs et montants. Ses références sont volontairement sans clés étrangères pour éviter la réécriture de l'historique lors d'une suppression. Ce journal n'est pas un archivage externe inviolable ; configurez un export externe surveillé avant la production.

## 3. Configurer le site statique
`supabase-config.js` contient déjà l'URL et la clé publishable communiquées pour le projet. Ces deux valeurs sont prévues pour être visibles dans le navigateur ; RLS est donc obligatoire. N'y placez aucun mot de passe ni clé secrète.
Dans Authentication / URL Configuration, configurez :
- Site URL : l'URL du site de test/publication.
- Redirect URLs : l'URL exacte du site suivie de `/app.html`, et l'URL locale de développement utilisée pendant les tests.

La page `auth.html` fournit inscription, connexion, récupération du mot de passe et confirmation e-mail avec Supabase Auth. Le nom du cabinet saisi à l'inscription est enregistré dans les métadonnées modifiables du compte uniquement comme donnée de démarrage, jamais comme preuve d'autorisation. Si la confirmation e-mail est activée, la page reprend ce nom après confirmation et appelle `create_initial_firm`; la fonction SQL n'accepte que l'utilisateur authentifié courant et crée le cabinet et son premier administrateur dans une transaction. Si ces métadonnées sont absentes, l'utilisateur doit saisir le nom après connexion. Ajoutez aux Redirect URLs l'URL exacte `https://bdssmdkacem-dot.github.io/Multy/auth.html?mode=recovery` pour la récupération. Inscription, confirmation et récupération nécessitent encore un test de bout en bout sur un projet Supabase de test avec confirmation et SMTP configurés.

## 4. Paramètres Auth obligatoires avant toute ouverture
- Activer la confirmation e-mail.
- Configurer SMTP fiable pour les messages de confirmation et de récupération ; ne pas dépendre des limites d'envoi du service par défaut.
- Configurer les URL autorisées et tester les liens de confirmation et de récupération.
- Définir une politique de mot de passe, limitation des tentatives, CAPTCHA/anti-bot selon le risque, et alertes d'abus.
- Configurer récupération/réinitialisation de compte et tester l'expiration des sessions.
- Garder les inscriptions en mode pilote privé jusqu'à la revue complète.
- Ne jamais désactiver RLS pour « faire fonctionner » une requête.

## 5. Critères d'acceptation avant production
- Inscription avec confirmation e-mail, connexion, déconnexion et récupération du compte testées sur Android/mobile.
- Vérification que l'utilisateur A ne peut lire/modifier les cabinets, entreprises et transactions de l'utilisateur B, y compris via requêtes directes REST.
- Tests négatifs pour rôle lecture seule, entreprise inconnue, identifiant falsifié et utilisateur non authentifié.
- Les clés secrètes restent côté serveur ; la clé publishable n'est utilisée qu'avec des politiques RLS testées.
- Sauvegarde/restauration, surveillance, audit externe, politique de confidentialité et revue juridique terminées.
- Connexion du tableau de bord à une API/données persistantes et suppression des données fictives clairement validée avant toute utilisation comptable réelle.

## 6. Publication
GitHub Pages est statique : il ne fournit pas de serveur privé. La page d'authentification peut utiliser Supabase depuis le navigateur uniquement grâce à la clé publishable et aux politiques RLS. Toute opération privilégiée, intégration sensible ou clé secrète doit passer par un environnement serveur sécurisé.

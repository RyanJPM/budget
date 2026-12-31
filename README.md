# Budget

Application de bureau pour le budget mensuel. Elle tourne sur l’ordinateur, sans navigateur. Une installation neuve est vide : les chiffres arrivent par un fichier de profil, pas dans le programme.

## Télécharger le programme

Le bouton vert **Code** télécharge le code source. Il n’y a pas de `Budget.exe` dedans.

Le programme est ce fichier :

https://github.com/RyanJPM/budget/releases/latest/download/Budget-Setup.zip

1. Télécharge `Budget-Setup.zip`.
2. Extrais-le dans un dossier que tu gardes.
3. Ouvre `Budget.exe`, qui est directement dans ce dossier.
4. L’icône **Budget** se pose sur le bureau.

Si Windows affiche SmartScreen : Informations complémentaires, puis Exécuter quand même.

## Profil

La page Profil crée, renomme et change de profil. L’export écrit un fichier `.budget` chiffré avec un mot de passe. Le même logiciel, sur un autre ordinateur, le relit avec ce mot de passe. Supprimer un profil demande trois confirmations, et propose d’abord d’enregistrer cette copie.

Le dépôt ne contient aucun budget. Garde le fichier `.budget` chez toi.

## Demandes depuis le téléphone

L’assistant peut préparer une dépense ou une vente pendant que l’ordinateur est éteint. Il dépose **un fichier JSON par demande** dans un dossier. Budget lit ce dossier au démarrage, puis environ chaque minute (et dès qu’un fichier apparaît). La demande passe par la mémoire de l’application, puis l’enregistrement habituel : le programme ne réécrit pas le budget par-dessus une saisie en cours.

Le bouton **Importer**, en bas, ouvre un fichier à la main. Le journal (ajout, modification, suppression, ignoré, échec) s’affiche en bas de la fenêtre et dans Réglages, section Demandes reçues.

### Pointer le dossier vers Google Drive

1. Installe Google Drive pour ordinateur et laisse-le synchroniser un dossier local.
2. Crée dedans un dossier vide, rien que pour ces demandes, par exemple `Budget demandes`.
3. Dans Budget : Réglages, Demandes reçues, **Choisir le dossier**, puis ce dossier local (souvent sous `Mon Drive` ou un lecteur `G:`).
4. Dis à l’assistant d’y déposer un seul `.json` par phrase (« j’ai dépensé 12 € en courses en espèces »). Au retour, c’est déjà dans le profil actif.

Le dossier par défaut, si tu n’en choisis pas, est le sous-dossier `inbox` à côté de `budget.json` (`%APPDATA%\budget\inbox`, ou le dossier que Windows a créé pour Budget). Le chemin exact est écrit dans Réglages.

Un fichier traité part dans `inbox/processed`, avec une note `.txt`. Un fichier refusé part dans `inbox/failed`, avec l’erreur. Rien n’est appliqué deux fois : le même `externalId` n’ajoute pas une deuxième ligne.

Phrase secrète, facultative : si tu en enregistres une, chaque fichier doit contenir le même `token`. Sans phrase, tout fichier de demande du dossier est accepté. Ne partage pas ce dossier. Aucun mot de passe Google n’est demandé : c’est le dossier déjà synchronisé sur l’ordinateur.

Les autres fichiers JSON du dossier (un export, une note) sont laissés en place. Seul un fichier qui contient `"op"` ou `"requests"` est une demande.

### Format d’une demande

UTF-8, un objet JSON, version 1. `source` identifie l’assistant (`grok`). `externalId` est l’identifiant stable de la ligne : on le garde sur la dépense ou la vente. `profile` est le nom du profil ; vide = le profil ouvert. Les mois sont `AAAA-MM`. Les montants sont des nombres, ou un texte du genre `12,50`.

`target` : `expense` (dépense) ou `sale` (vente). `op` : `add`, `update`, `delete`. Pour une dépense, `item.kind` vaut `once` (une fois), `repeat` (chaque mois, du début à la fin inclus) ou `installment` (un premier prélèvement, puis `count` suivants).

Une dépense dont le nom est celui d’une charge (loyer, électricité, AXA, Free, …) ou d’une dette / d’un prêt est **ignorée**, pour ne pas la compter deux fois. Le journal le dit. Les éléments saisis à la main n’ont pas d’`externalId` : une modification ou une suppression peut les retrouver avec `match` (nom + mois, ou mois de début pour une répétition ou un prélèvement) et leur pose alors l’`externalId`.

```json
{
  "version": 1,
  "source": "grok",
  "profile": "",
  "token": "",
  "op": "add",
  "target": "expense",
  "externalId": "grok-2026-12-04-courses",
  "item": { "kind": "once", "label": "Courses", "amount": 12, "month": "2026-12" }
}
```

Plusieurs mois :

```json
{
  "version": 1,
  "source": "grok",
  "op": "add",
  "target": "expense",
  "externalId": "grok-salle-2026",
  "item": { "kind": "repeat", "label": "Salle", "amount": 30, "start": "2026-12", "end": "2027-03" }
}
```

Prélèvement : 80 € en décembre, puis 40 € trois fois (`count` est le nombre de suivants, pas le total).

```json
{
  "version": 1,
  "source": "grok",
  "op": "add",
  "target": "expense",
  "externalId": "grok-velo",
  "item": { "kind": "installment", "label": "Vélo", "start": "2026-12", "first": 80, "next": 40, "count": 3 }
}
```

Vente :

```json
{
  "version": 1,
  "source": "grok",
  "op": "add",
  "target": "sale",
  "externalId": "grok-vente-velo",
  "item": { "label": "Vélo", "amount": 120, "month": "2026-12" }
}
```

Modifier le montant d’une ligne déjà importée :

```json
{
  "version": 1,
  "source": "grok",
  "op": "update",
  "target": "expense",
  "externalId": "grok-2026-12-04-courses",
  "item": { "amount": 15 }
}
```

Modifier une dépense saisie à la main (sans `externalId` dans le budget) :

```json
{
  "version": 1,
  "source": "grok",
  "op": "update",
  "target": "expense",
  "externalId": "grok-2026-12-04-courses",
  "match": { "label": "Courses", "month": "2026-12" },
  "item": { "amount": 15 }
}
```

Supprimer :

```json
{
  "version": 1,
  "source": "grok",
  "op": "delete",
  "target": "expense",
  "externalId": "grok-2026-12-04-courses"
}
```

Supprimer une ligne saisie à la main :

```json
{
  "version": 1,
  "source": "grok",
  "op": "delete",
  "target": "expense",
  "match": { "label": "Courses", "month": "2026-12" }
}
```

Plusieurs demandes dans un seul fichier (moins sûr si Drive synchronise à moitié ; un fichier par demande est préférable) :

```json
{
  "version": 1,
  "source": "grok",
  "requests": [
    { "op": "add", "target": "expense", "externalId": "grok-pain", "item": { "kind": "once", "label": "Pain", "amount": 4, "month": "2026-12" } }
  ]
}
```

Schéma d’un ajout (une suppression n’a pas besoin d’`item`, une ligne saisie à la main se retrouve avec `match`) :

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "type": "object",
  "required": ["op", "target", "externalId", "item"],
  "properties": {
    "version": { "const": 1 },
    "source": { "type": "string" },
    "profile": { "type": "string" },
    "token": { "type": "string" },
    "op": { "enum": ["add", "update", "delete"] },
    "target": { "enum": ["expense", "sale"] },
    "externalId": { "type": "string" },
    "category": { "type": "string", "description": "Alias de item.category, dépense du mois pour une dépense ponctuelle." },
    "parent": { "type": "string", "description": "Alias de category." },
    "merchant": { "type": "string" },
    "match": {
      "type": "object",
      "properties": {
        "label": { "type": "string" },
        "month": { "type": "string", "pattern": "^[0-9]{4}-[0-9]{2}$" }
      }
    },
    "item": {
      "type": "object",
      "properties": {
        "kind": { "enum": ["once", "repeat", "installment"] },
        "label": { "type": "string" },
        "amount": { "type": "number" },
        "month": { "type": "string", "description": "Pour une rentrée : un seul mois. Égal à start après enregistrement." },
        "start": { "type": "string", "description": "Premier mois d’une rentrée, AAAA-MM." },
        "end": { "type": "string", "description": "Dernier mois d’une rentrée. Vide = sans limite." },
        "first": { "type": "number" },
        "next": { "type": "number" },
        "count": { "type": "integer" },
        "category": { "type": "string", "description": "Dépense du mois qui reçoit la ligne. Alias : parent." },
        "parent": { "type": "string" },
        "merchant": { "type": "string", "description": "Commerçant, comparé aux mots-clés si category est absent." }
      }
    }
  }
}
```

Un second `add` avec le même `externalId` et les mêmes chiffres ne crée pas de doublon. Pour changer le montant, envoie `update`. Un `add` différent pour le même `externalId` est refusé.

Autre rentrée (argent reçu en plus du salaire). `month` seul = un seul mois (`start` et `end` égaux). `start` obligatoire si on ne met pas `month`. `end` vide = chaque mois à partir de `start`, sans limite. `month` est toujours recopié égal à `start`, pour qu’une version 1.6 relise au moins le mois de début.

```json
{
  "version": 1,
  "source": "grok",
  "op": "add",
  "target": "income",
  "externalId": "grok-action-logement-2026-12",
  "item": { "label": "Action Logement", "amount": 180, "month": "2026-12" }
}
```

Plusieurs mois, de décembre 2026 à décembre 2027 inclus :

```json
{
  "version": 1,
  "source": "grok",
  "op": "add",
  "target": "income",
  "externalId": "grok-prime-2026",
  "item": { "label": "Prime d’activité", "amount": 90, "start": "2026-12", "end": "2027-12" }
}
```

Ligne dans une dépense déjà là (par exemple 12 € de plus dans Courses de décembre). Si Courses n’existe pas, la ligne est créée. Le même `externalId` n’ajoute pas la ligne deux fois. S’il y avait déjà un montant sans détail, il devient une ligne « Solde initial », puis la nouvelle s’ajoute.

```json
{
  "version": 1,
  "source": "grok",
  "op": "add",
  "target": "expense",
  "externalId": "grok-courses-2026-12-04",
  "match": { "label": "Courses", "month": "2026-12" },
  "item": {
    "label": "Courses",
    "month": "2026-12",
    "entry": { "day": "2026-12-04", "note": "Carrefour", "amount": 12 }
  }
}
```

Petite dépense rangée dans une dépense du mois (Courses, Laverie, …). `category` est facultatif. `parent` est le même champ. Sans lui, Budget compare le libellé, et le champ facultatif `merchant`, aux mots-clés de Réglages (Petites dépenses) : mot entier, sans tenir compte des majuscules ni des accents. « Free » ne prend pas « Freezer ». S’il n’y a pas de mot, la dépense reste seule, comme avant. La dépense du mois est créée si elle manque. Son montant est la somme des lignes. Le même `externalId` ne crée pas la ligne deux fois. `update` et `delete` avec cet `externalId` modifient ou retirent la ligne, pas une autre dépense.

```json
{
  "version": 1,
  "source": "grok",
  "op": "add",
  "target": "expense",
  "externalId": "grok-monster-2026-12-04",
  "item": {
    "kind": "once",
    "label": "Monster",
    "amount": 2.8,
    "month": "2026-12",
    "category": "Courses",
    "merchant": "Carrefour"
  }
}
```

`category` et `parent` peuvent aussi être à côté de `op`, au lieu d’être dans `item`. Ça ne concerne qu’une dépense ponctuelle (`once`). Une répétition ou un prélèvement reste une dépense à part. Le bandeau écrit alors `Monster 2,80 € → Courses`.

Au démarrage, et à chaque lecture du dossier, un bandeau liste ce qui a été ajouté, modifié, supprimé, ignoré ou refusé. On le ferme, il ne bloque pas la page.

Dans Réglages, Autres rentrées est une liste (libellé, début, fin, montant). La fin vide continue chaque mois. Le même début et la même fin ne comptent qu’une fois. L’extra d’un mois différent retire toujours de l’argent.

Sur Ce mois, à côté de Déjà en poche, l’interrupteur **Report** est allumé : le reste des mois d’avant s’accumule. **À zéro** montre le mois seul. Ce choix reste sur cet ordinateur, il n’est pas dans le fichier de profil.

Dans Dépenses, Détail ouvre les lignes (jour, note, montant) dont la somme fait le total. Une dépense ancienne, avec seulement un montant, continue de compter tant qu’on n’ajoute pas de ligne.

## Revenir à la version 1.6.0

La version 1.6.0 reste publiée : https://github.com/RyanJPM/budget/releases/tag/v1.6.0

Au premier lancement de la 1.7, le programme copie `budget.json` vers `budget.backup-1.6.json`, dans le même dossier (`%APPDATA%\budget`, à côté du budget). Cette copie n’est faite qu’une fois : un second lancement ne l’écrase pas.

Les rentrées enregistrées par la 1.7 gardent le champ `month`, égal au mois de début. La 1.6 les ouvre donc sans erreur. Elle ne compte qu’une fois, au mois de début. Une rentrée qui continue plusieurs mois ne se voit en entier que dans la 1.7.

Pour retrouver exactement les chiffres d’avant la 1.7 :

1. Quitte Budget.
2. Dans le dossier du budget, remplace `budget.json` par une copie de `budget.backup-1.6.json` (garde la copie de côté).
3. Réinstalle le programme de la 1.6.0 : télécharge `Budget-Setup.zip` de cette release, extrais-le, lance `Budget.exe`.

## Saisie

Le salaire habituel est touché le mois suivant. Une facture se met dans les charges : n’importe quel nom, pas seulement celles déjà prévues. Premier mois vide : elle est là depuis le début. Un premier mois la fait commencer ce mois-là, et les mois d’avant ne la comptent pas. Une course, un achat ou un prélèvement se met dans les dépenses : une fois, plusieurs mois, ou un premier montant puis des suivants. Les montants acceptent la virgule. Si le nom d’un achat ponctuel correspond à une catégorie de Petites dépenses, dans Réglages, il est rangé dans cette dépense du mois. Annuler le retire. Garder séparée le laisse à part.

Sauter un mois, sur une dépense, décale un prélèvement : le mois sauté n’est pas annulé, les suivants avancent d’un cran. Une dépense répétée est seulement en pause ce mois-là. Une dépense unique passe au mois suivant.

Une vente se range dans Objets vendus, le mois où l’argent est encaissé. Le minimum à garder reste dans la poche et n’est pas une dépense. Vide, il vaut 150 €. Écris 0 pour ne rien garder.

Le bouton Design, en bas, propose Défaut, trois apparences claires et trois sombres. Clair et sombre ne concernent que Défaut. Ce choix reste sur l’ordinateur, il n’est pas dans le fichier de profil.

Les remboursements prévus du mois restent dus. Une dépense peut faire passer le reste en négatif, et ce négatif se reporte au mois suivant si le report est allumé. Dans Réglages, Découvert autorisé affiche un avertissement sous ce montant. 0 = pas de limite affichée. La saisie reste possible.

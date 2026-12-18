# MotorVault 1.0 — Vehicle Command Center

Готов private multi-user dashboard за Audi, Renault и всякакви марки автомобили.

## 🚀 Railway (кратко)

1. Разархивирай проекта, сложи файловете в нов GitHub repository (или качи папката през Railway CLI).
2. Railway → **New Project → Deploy from GitHub Repo** → избери repository-то. Проектът използва Node.js и `npm start`.
3. Railway → **Variables**:
   - `NODE_ENV` = `production`
   - `SETUP_KEY` = **дълъг таен код, измислен от теб** (минимум 20 случайни символа).
   - `DATA_DIR` = `/app/data`
4. **Задължително за запазване на данните:** Railway → Service → **Volumes → Add Volume** → mount path `/app/data`. Без volume базата може да се загуби при redeploy!
5. Railway → Settings / Networking → **Generate Domain**. Отвори публичния URL. Ще се появи първоначална настройка.
6. Създай администраторски профил с име, имейл, парола (10+ символа) и `SETUP_KEY`.
7. От **Settings → Покани друг шофьор** генерирай еднократен код. Другият потребител избира „Създай профил“ и въвежда кода.
8. По желание Cloudflare → DNS → CNAME `garage` → Railway service domain. Добави `garage.ilieff.me` като custom domain в Railway. Използвай `CNAME` към точния Railway target от dashboard-а; не посочвай произволен домейн.

**Важно:** Променливата `SETUP_KEY` е за създаване на първия администратор, не е паролата на всички потребители. Може да бъде изтрита след първоначалната настройка.

## Локално

```bash
npm install
# Linux/macOS:
SETUP_KEY='дълъг-таен-код' npm start
# Windows PowerShell:
$env:SETUP_KEY='дълъг-таен-код'; npm start
```

Отвори http://localhost:3000 . Node 20+.

## Функционалности

- 100% отделни лични профили, администраторско генериране на еднократни 7-дневни покани.
- Защитена парола с bcrypt; 30-дневна httpOnly SameSite cookie сесиен токен, хеширан в SQLite.
- Неограничени автомобили: марка, модел, VIN, километраж, двигател, скоростна кутия, цвят, бележки.
- Гориво: дата, км, литри, цена, пълен/частичен резервоар, бензиностанция.
- Обслужване: ремонти, цена, сервизни напомняния по километри и месеци.
- Разходи: застраховки, данъци, гуми, автомивка и др.
- Dashboard с месечни графики и последна активност, детайлно досие на автомобил.
- JSON архив на личните данни; промяна на парола; мобилен адаптивен интерфейс.

### Бележки

- Сервизните напомняния се показват при отваряне на досието на автомобила, няма автоматични имейли/push notifications.
- Разходът на гориво е **ориентировъчен**, изчислен между последователни отчетени пълни резервоари; частични/липсващи зареждания могат да го изкривят.
- Няма автоматичен import/restore на JSON архив в UI — той е за сигурно съхранение и евентуално бъдеща миграция.
- SQLite е подходящ за личен/малък екипен проект. За production пази резервни копия и наблюдавай Railway storage/volume.
- Сумите са в EUR, километражът е в км.
- Не комитвай `.env` или `data/*.sqlite` в публично repo.

## Структура

```
server.js          Express + SQLite + API + authentication
public/index.html  SPA layout
public/styles.css  responsive futuristic theme
public/app.js      interface, forms, data tables, charts
public/icon.svg    original app icon
railway.json       deployment settings
.env.example       example config
```

Версия 1.0 — стартов production-oriented MVP, не е преминала през външен security audit.

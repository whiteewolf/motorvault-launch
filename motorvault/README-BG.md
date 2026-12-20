# MotorVault — ILIEFF.ME Status Integration

Това е **интеграционен модул**, не пълно копие на MotorVault. Тук не разполагаме с актуалния му изходен ZIP, затова НЕ заменяме `server.js` и не пипаме SQLite, автомобилите, качените снимки или сесиите.

1. Добави `public-status-addon.js` до `server.js` в съществуващия MotorVault проект.
2. В `server.js`, **след** създаването на Express `app`, но **преди** catch-all маршрута, добави:

```js
app.use(require('./public-status-addon')({ version: '2.0' }));
```

3. Не добавяй второ `express()` приложение. Нужен е съществуващият `express` пакет от MotorVault.
4. Деплойни и провери `https://YOUR-MOTORVAULT-HOST/api/public-status` и `/api/public-meta`.
5. В ilieff.me → Control избери MotorVault → „Автоматично от приложението“.

## Настройки (Railway Variables, незадължителни)

- `MOTORVAULT_STATUS_LEVEL=operational` — допустими са `operational`, `degraded`, `restoring`, `major`, `unavailable`.
- `MOTORVAULT_SITE_LOCKED=false` — задавай `true` **само** ако самият MotorVault реално блокира публичния достъп. Тази интеграция не заключва сайта.
- `MOTORVAULT_STATUS_MESSAGE=` — публично съобщение.

**Важно:** Тези стойности са ръчно задавани, не се синхронизират с индивидуалния App Lock на потребителите. Ако не настройваш общия MotorVault статус, ilieff.me може да остане в ръчен режим. Не публикувай пароли, автомобили или лични данни в публичния endpoint. Променен статус през Railway Variables изисква нов deployment/restart.

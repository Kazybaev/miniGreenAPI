# Mini Green API

MVP-сервис для одного WhatsApp аккаунта через WhatsApp Web и `whatsapp-web.js`.

Проект специально сделан как отдельный чистый сервис без AI-логики, Dify, Telegram, FastAPI и прикладной бизнес-логики. Его задача одна: дать простой слой для подключения WhatsApp, приёма сообщений, отправки сообщений, отображения QR-кода и работы через REST API.

## Что делает сервис

- Подключает один WhatsApp аккаунт через QR-код.
- Хранит auth state в папке `sessions/`.
- Автоматически пытается переподключиться после разрыва соединения.
- Принимает входящие сообщения и сохраняет последние сообщения в памяти.
- Отправляет новые входящие сообщения во внешний backend через `WEBHOOK_URL`, если он задан.
- Позволяет отправлять сообщения через REST API.
- Показывает статус, QR-код и последние сообщения в простом web UI.
- Отправляет обновления статуса, QR и новых сообщений в realtime через Socket.IO.

## Стек

- Node.js 20+
- Express.js
- whatsapp-web.js
- Socket.IO
- qrcode
- pino
- cors
- dotenv
- nodemon

## Структура проекта

```text
mini-green-api/
  package.json
  .env.example
  README.md
  src/
    index.js
    config.js
    whatsapp/
      client.js
      session.js
      messageStore.js
    routes/
      api.routes.js
      ui.routes.js
    services/
      webhook.service.js
    public/
      index.html
      app.js
      style.css
```

## Установка

```bash
npm install
```

## Настройка окружения

Создай `.env` на основе `.env.example`.

```env
PORT=3000
WEBHOOK_URL=
LOG_LEVEL=info
SESSION_DIR=./sessions
MAX_MESSAGES=50
```

### Переменные

- `PORT` - порт HTTP сервера.
- `WEBHOOK_URL` - внешний URL, куда отправлять входящие сообщения.
- `LOG_LEVEL` - уровень логирования `pino`.
- `SESSION_DIR` - папка для хранения WhatsApp auth state.
- `MAX_MESSAGES` - сколько последних входящих сообщений хранить в памяти и отдавать через API/UI.

## Безопасная публикация в GitHub

Перед публикацией проекта в GitHub не коммить локальные секреты и сессионные данные.

В репозитории уже предусмотрен `.gitignore`, который исключает:

- `.env`
- `sessions/`
- `.wwebjs_cache/`
- `node_modules/`
- runtime-логи

Что можно публиковать:

- исходный код
- `package.json`
- `package-lock.json`
- `.env.example`
- `README.md`

Что нельзя публиковать:

- реальный `.env`
- активную WhatsApp сессию из `sessions/`
- любые локальные токены, cookies и browser cache

Если перед публикацией ты уже логинился в WhatsApp на этой машине, это нормально: сессия останется локально, но не попадёт в git при обычном `git add .`.

## Запуск

Dev-режим:

```bash
npm run dev
```

Production-режим:

```bash
npm start
```

## Как открыть UI

После запуска открой:

```text
http://localhost:3000
```

На странице доступны:

- статус подключения
- QR-код для сканирования
- кнопка `Restart`
- кнопка `Logout`
- форма `Send Message`
- список последних входящих сообщений

## Как подключить WhatsApp

1. Запусти сервис.
2. Открой UI в браузере.
3. Дождись статуса `qr`.
4. Открой WhatsApp на телефоне.
5. Перейди в Linked Devices.
6. Сканируй QR-код с экрана.
7. После успешной привязки статус станет `connected`.

Сессия будет сохранена в `sessions/`, поэтому повторное сканирование QR обычно не потребуется, пока сессия валидна.

## Статусы подключения

- `disconnected`
- `qr`
- `connecting`
- `connected`

## REST API

Все ответы API возвращаются в JSON.

### `GET /api/status`

Пример ответа:

```json
{
  "status": "connected",
  "phone": "996555123456",
  "lastConnection": "2026-04-24T12:34:56.000Z"
}
```

### `GET /api/qr`

Если QR доступен, вернётся base64 data URL:

```json
{
  "qr": "data:image/png;base64,...",
  "status": "qr"
}
```

### `POST /api/send-message`

Можно передавать либо `chatId`, либо `phone`.

Вариант 1:

```json
{
  "chatId": "996555123456@c.us",
  "message": "Привет"
}
```

Вариант 2:

```json
{
  "phone": "996555123456",
  "message": "Привет"
}
```

Пример ответа:

```json
{
  "success": true,
  "messageId": "ABCDEF123456",
  "chatId": "996555123456@c.us"
}
```

Примечание: API использует стандартный формат WhatsApp Web `@c.us`.

### `GET /api/messages`

Возвращает последние входящие сообщения:

```json
[
  {
    "id": "ABCDEF123456",
    "chatId": "996555123456@c.us",
    "from": "996555123456@c.us",
    "text": "Привет",
    "timestamp": "2026-04-24T12:34:56.000Z",
    "fromMe": false
  }
]
```

### `POST /api/logout`

Удаляет текущую сессию, разлогинивает аккаунт и запускает новый цикл авторизации.

Пример ответа:

```json
{
  "success": true,
  "status": "connecting"
}
```

### `POST /api/restart`

Перезапускает WhatsApp client без удаления сессии.

Пример ответа:

```json
{
  "success": true,
  "status": "connecting"
}
```

## Примеры curl

### Проверка статуса

```bash
curl http://localhost:3000/api/status
```

### Отправка сообщения по phone

```bash
curl -X POST http://localhost:3000/api/send-message \
  -H "Content-Type: application/json" \
  -d "{\"phone\":\"996555123456\",\"message\":\"Привет\"}"
```

### Отправка сообщения по chatId

```bash
curl -X POST http://localhost:3000/api/send-message \
  -H "Content-Type: application/json" \
  -d "{\"chatId\":\"996555123456@c.us\",\"message\":\"Привет\"}"
```

## WEBHOOK_URL

Если в `.env` задан `WEBHOOK_URL`, то каждое новое входящее сообщение будет отправлено туда методом `POST`.

Payload:

```json
{
  "event": "message.received",
  "chatId": "996555123456@c.us",
  "from": "996555123456@c.us",
  "text": "Привет",
  "messageId": "ABCDEF123456",
  "timestamp": "2026-04-24T12:34:56.000Z"
}
```

Это позволяет легко подключить внешний backend.

## Как подключить внешний backend через WEBHOOK_URL

Сценарий интеграции:

1. Mini Green API получает новое WhatsApp сообщение.
2. Mini Green API отправляет webhook в твой backend, например FastAPI.
3. FastAPI обрабатывает сообщение.
4. FastAPI вызывает Dify или другую AI/LLM систему.
5. FastAPI получает итоговый текст ответа.
6. FastAPI отправляет ответ обратно в Mini Green API через `POST /api/send-message`.

То есть поток такой:

```text
WhatsApp -> Mini Green API -> WEBHOOK_URL (FastAPI) -> Dify -> FastAPI -> POST /api/send-message -> WhatsApp
```

Важно: Dify и FastAPI в этот проект не добавляются. Этот сервис остаётся только WhatsApp API-слоем.

## Важные детали реализации

- Сообщения `fromMe=true` игнорируются.
- Для защиты от дублей используется `processedMessageIds` в `Set`.
- Хранятся только последние входящие сообщения в памяти.
- Сессия хранится на файловой системе через `sessions/`.
- UI получает обновления статуса, QR и сообщений в realtime через Socket.IO.
- CORS включён.
- Static UI раздаётся через Express.
- Входящие сообщения логируются через `pino`.

## Ограничения

Это MVP и неофициальная интеграция через WhatsApp Web.

- Сервис не использует официальный WhatsApp Business API.
- `whatsapp-web.js` работает поверх WhatsApp Web через Puppeteer.
- Для production-нагрузок стоит отдельно продумать устойчивое хранилище auth state, персистентную очередь, мониторинг и защиту от rate limits.

Используй сервис аккуратно и с пониманием того, что это неофициальный способ интеграции.

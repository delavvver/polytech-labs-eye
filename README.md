# POLYTECH LABS // EYE CONTROL

Локальное веб-приложение — экспериментальная программная оболочка с центральным процедурным цифровым глазом, оконной системой, реальным видеопотоком с камеры (OpenCV), настройками поведения и калибровкой, подключением ИИ, системным мониторингом, консолью отладки и опциональным мостом к ESP32-S3.

## Архитектура

```text
POLYTECH-LABS/
├── backend/
│   ├── __init__.py
│   ├── main.py              # FastAPI, REST API, WebSocket, статика frontend
│   ├── camera.py            # OpenCV: поиск устройств, захват, MJPEG поток, FPS
│   ├── eye_controller.py    # Состояния глаза и сохранение настроек в data/eye_settings.json
│   ├── ai_connector.py      # Провайдеры ИИ, защищённое хранение ключей, проверка связи
│   ├── system_monitor.py    # Реальная телеметрия CPU/RAM/uptime (psutil)
│   ├── esp32_bridge.py      # Опциональный мост к ESP32-S3 (IMU, 2× SG90, микрофон)
│   └── websocket_manager.py # Двусторонняя шина событий и буфер логов
├── frontend/
│   ├── index.html           # Desktop shell, логотип, SVG-глаз, 6 окон, панель задач
│   ├── css/
│   │   ├── main.css         # Типографика Roboto, монохромная палитра, базовые контролы
│   │   ├── desktop.css      # Сетка, верхняя панель, нижняя панель задач, уведомления
│   │   ├── windows.css      # Оформление окон, вкладок, камеры, консоли, XY-падов
│   │   └── eye.css          # Анимации состояний и калибровочный оверлей глаза
│   ├── js/
│   │   ├── main.js          # Инициализация и привязка событий WebSocket
│   │   ├── websocket.js     # Клиент WebSocket с автопереподключением
│   │   ├── desktop.js       # Часы, индикаторы статуса, уведомления, boot-экран
│   │   ├── window-manager.js# Перемещение, ресайз, фокус, свернуть/развернуть, layout
│   │   ├── eye.js           # Процедурный SVG-глаз (NGC 6543), моргание, слежение
│   │   ├── camera.js        # Окно CAM-01
│   │   ├── settings.js      # Окно EYE-02 (внешний вид, поведение, калибровка)
│   │   ├── ai.js            # Окно AI-03
│   │   ├── system.js        # Окно SYS-04
│   │   ├── console.js       # Окно LOG-05
│   │   └── hardware.js      # Окно HW-06 (опциональный ESP32-S3)
│   └── assets/
│       └── polytech-labs-mark.svg
├── requirements.txt
└── config.example.json
```

## Установка и запуск

```powershell
cd C:\Users\ksmyl\.gemini\antigravity\scratch\POLYTECH-LABS
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn backend.main:app --host 127.0.0.1 --port 8000 --reload
```

Откройте в браузере:

```text
http://127.0.0.1:8000
```

## Честный статус ограничений и зависимостей

- Если `opencv-python` не установлен в окружении, окно `CAM-01` честно покажет статус `NO_OPENCV` и ошибку без имитации видеопотока.
- Если `psutil` не установлен, `SYS-04` отобразит `N/A` для CPU/RAM и подсказку об установке `psutil`.
- Модуль `HW-06` (ESP32-S3) работает с реальными эндпоинтами прошивки (`/eye.json`, `/servo.json`, `/status.json`, `/servo?id=...&a=...`, `/servo/home`). Если адрес не указан или устройство недоступно, отображается `UNCONFIGURED` / `OFFLINE` — фиктивные данные не генерируются.
- API-ключи ИИ сохраняются локально в `data/ai_secrets.json` (файл исключён через `.gitignore`) и никогда не возвращаются в открытом виде на frontend (отображается только маска).
- Метод `AIConnector.complete()` подготовлен как точка расширения для будущего голосового ассистента (поддерживаются `openai`, `custom` OpenAI-compatible и `ollama`; адаптеры для `anthropic`/`google` chat completion пока помечены явно через `NotImplementedError`).

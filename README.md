# CROCUS / Protea: сайт з автоматичним пошуком посилань

## Файли
- `index.html` - сайт (один файл; читає `releases.json`)
- `releases.json` - усі релізи й посилання на платформи
- `covers/` - обкладинки нових релізів (jpg, ~600 px)
- `scripts/update-links.mjs` - шукає посилання на Apple Music, iTunes, Deezer, Spotify, YouTube Music, YouTube, SoundCloud, Amazon
- `.github/workflows/site.yml` - щодня запускає скрипт і публікує сайт

## Одноразове налаштування на GitHub
1. Завантажте всі файли в репозиторій (разом з папкою `.github`).
2. Settings -> Pages -> Build and deployment -> Source: **GitHub Actions**.
3. Actions -> Update links and deploy site -> Run workflow (перший запуск).

## Як додати новий реліз
1. Завантажте обкладинку в `covers/` (наприклад, `covers/crocus105.jpg`).
2. У `releases.json` додайте блок (UPC дає дистриб'ютор; якщо його немає, замість `upc` вкажіть `"seed": "посилання на реліз у Spotify чи Apple Music"`):

```json
{
 "label": "crocus",
 "num": "105",
 "artist": "Artist Name",
 "title": "Track Title",
 "date": "2026-12-18",
 "upc": "1234567890123",
 "auto": true,
 "cover": "covers/crocus105.jpg",
 "links": { "beatport": "https://www.beatport.com/release/track-title/1234567" }
}
```
3. Commit. Скрипт сам знайде решту платформ; поки реліз не з'явився на Spotify/Apple, він повторює пошук щодня (до 21 дня), потім вимикає `auto`.
4. Beatport додається вручну, бо публічного API для цього немає.

## Обмеження
- Посилання з Odesli іноді приходять із затримкою після релізу. Перевірте результат і виправте вручну в `releases.json`, якщо потрібно.
- Сайт треба відкривати за веб-адресою, не двічі клікнувши `index.html` (інакше браузер не завантажить `releases.json`).

## Прихована анкета для артистів
- Файл `artist-profile-x7k2p9.html` не має посилань на сайті й не індексується (noindex).
- Дайте артисту посилання: `https://ВАШ-САЙТ/artist-profile-x7k2p9.html?r=CROCUS105` (частина `?r=...` додає номер релізу в анкету).
- Артист заповнює форму й або натискає "Send to the label" (якщо в коді вказано ключ Web3Forms), або завантажує .txt і надсилає його вам листом чи в Telegram.
- Файл у форматі вашого шаблону `Artist+Release profile.txt`.
